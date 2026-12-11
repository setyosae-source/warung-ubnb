const origin='https://ubnb.pw';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
const actions=new Set(['events','online_events','online_invite','online_invite_official','online_open','online_match','terminal_match','event_status','event_person_status','event_invite','event_terminal']);
function vectors(base64:string,count:number){const bytes=Uint8Array.from(atob(base64.replace(/\s/g,'')),c=>c.charCodeAt(0));if(bytes.length!==count*512)throw Error('Dimensi sampel tidak valid');const view=new DataView(bytes.buffer);return Array.from({length:count},(_,j)=>{const v=Array.from({length:128},(_,i)=>view.getFloat32((j*128+i)*4,true));if(v.some(n=>!Number.isFinite(n)||Math.abs(n)>5)||v.reduce((n,x)=>n+x*x,0)<.01)throw Error('Sampel tidak valid');return v})}
function robustScore(ds:number[]){const sorted=[...ds].sort((a,b)=>a-b),mean=sorted.reduce((a,b)=>a+b,0)/3;return mean<=.5?mean:(sorted[0]<=.43&&sorted[1]<=.47&&sorted[2]<=.80?sorted[1]:mean)}
function distance(a:number[],b:number[]){return Math.sqrt(a.reduce((s,x,i)=>s+(x-b[i])**2,0))}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return response(405,{ok:false,error:'Metode tidak valid'});
 if(req.headers.get('origin')!==origin)return response(403,{ok:false,error:'Akses tidak diizinkan'});
 try{
  if(Number(req.headers.get('content-length')||0)>8192)return response(413,{ok:false,error:'Data terlalu besar'});
  const raw=await req.text();if(raw.length>8192)return response(413,{ok:false,error:'Data terlalu besar'});
  const body=JSON.parse(raw);if(!body||typeof body!=='object'||!actions.has(body.action)||typeof body.token!=='string'||body.token.length<16||body.token.length>512||!body.data||typeof body.data!=='object'||Array.isArray(body.data))return response(400,{ok:false,error:'Permintaan tidak valid'});
  const action=body.action,token=body.token,d=body.data;let data:Record<string,string>={};let probes:number[][]|undefined;let gpsOk=false;let gps:Record<string,number>|undefined;
  if(action==='online_invite'||action==='online_invite_official')data={did:String(d.did||'').slice(0,128),event_id:String(d.event_id||'').slice(0,18),confirm:String(d.confirm||'').slice(0,16)};
  if(action==='terminal_match'||action==='online_match'){
   if(typeof d.descriptors!=='string'||![684,1368].includes(d.descriptors.length))return response(400,{ok:false,error:'Sampel tidak valid'});
   probes=vectors(d.descriptors,d.descriptors.length===684?1:2);if(probes.length===2&&distance(probes[0],probes[1])>.55)return response(400,{ok:false,error:'Sampel tidak konsisten'});
   if(action==='terminal_match')data={event_id:String(d.event_id||'').slice(0,18)};else {const g=d.gps;gpsOk=!!g&&typeof g.lat==='number'&&Number.isFinite(g.lat)&&Math.abs(g.lat)<=90&&typeof g.lng==='number'&&Number.isFinite(g.lng)&&Math.abs(g.lng)<=180&&typeof g.accuracy==='number'&&Number.isFinite(g.accuracy)&&g.accuracy>=0;if(gpsOk)gps={lat:g.lat,lng:g.lng,accuracy:g.accuracy};data={gps_ok:gpsOk?'yes':'no'}};
  }
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!key)return response(503,{ok:false,error:'Layanan belum tersedia'});
  if(action.startsWith('event_')){const ed={code:String(d.code||'').slice(0,4),confirm:String(d.confirm||'').slice(0,16),operator:typeof d.operator==='string'?d.operator.slice(0,512):'',selected:typeof d.selected==='string'?d.selected.slice(0,64):'',entry:typeof d.entry==='string'?d.entry.slice(0,64):''};const rr=await fetch(url+'/rest/v1/rpc/ubaid_face_event_entry_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:ed})});const result=await rr.json();if(!rr.ok)return response(400,{ok:false,error:result.code==='P0001'?String(result.message).slice(0,160):'Permintaan tidak berhasil'});return response(result.ok?200:403,result)}
  const r=await fetch(url+'/rest/v1/rpc/ubaid_face_match_pilot_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:data})});
  const j=await r.json();if(!r.ok)return response(400,{ok:false,error:j.code==='P0001'?String(j.message).slice(0,160):'Permintaan tidak berhasil'});
  if(!probes)return response(200,j);
  // The gallery exists solely inside the service response; never send templates to browsers.
  const gallery=Array.isArray(j.gallery)?j.gallery:[];
  const scores=gallery.map((p:{nama:string;kelompok:string;did:string;template:string})=>{const templates=vectors(p.template,3);const ds=probes!.map(v=>robustScore(templates.map(t=>distance(v,t))));return {nama:p.nama,kelompok:p.kelompok,did:p.did,d:Math.max(...ds)}}).sort((a:{d:number},b:{d:number})=>a.d-b.d);
  const best=scores[0],second=scores[1],match=!!best&&best.d<=.5&&(!second||second.d-best.d>=.07);
  let receipt=null,officialResult=null;if(match&&action==='online_match'&&j.record_required){const rr=await fetch(url+'/rest/v1/rpc/ubaid_face_match_pilot_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:'online_record',p_token:token,p_data:{nonce:j.nonce,gps_ok:gpsOk?'yes':'no',...(j.official&&gps?{gps}:{})}})});const recorded=await rr.json();if(!rr.ok||!recorded.ok)return response(400,{ok:false,error:'Verifikasi cocok tetapi hasil uji belum disimpan'});receipt=recorded.receipt;officialResult=recorded.official_result||null}return response(200,{ok:true,match,empty:!gallery.length,remaining:j.remaining, ...(match?{nama:best.nama,kelompok:best.kelompok,did:best.did}:{}),receipt,official_result:officialResult,pilot:!j.official});
 }catch{return response(400,{ok:false,error:'Permintaan tidak valid atau pemrosesan gagal'})}
});
