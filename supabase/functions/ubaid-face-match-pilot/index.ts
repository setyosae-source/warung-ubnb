const origin='https://ubnb.pw';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
const actions=new Set(['events','online_events','online_invite','online_invite_official','online_open','online_match','terminal_match','event_status','event_person_status','event_invite','event_terminal','event_scan','event_diag','ppg_scan','ppg_list','ppg_open']);
const diagHash="976f3338127a3fa8d02f77d5490fa8facfa4723d8b3d1218ce8133aa89ab05f9",diagEventHash="5db23bd376a849a4ac5383f627785dd24b008d07bb5fb7ce5242f127671c8b49",diagExpires=1797337268890;
async function sha256Hex(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('')}
function vectors(base64:string,count?:number){const bytes=Uint8Array.from(atob(base64.replace(/\s/g,'')),c=>c.charCodeAt(0));if(count===undefined){if(![1536,2048].includes(bytes.length))throw Error('Dimensi template tidak valid');count=bytes.length/512;}if(bytes.length!==count*512)throw Error('Dimensi sampel tidak valid');const view=new DataView(bytes.buffer);return Array.from({length:count},(_,j)=>{const v=Array.from({length:128},(_,i)=>view.getFloat32((j*128+i)*4,true));if(v.some(n=>!Number.isFinite(n)||Math.abs(n)>5)||v.reduce((n,x)=>n+x*x,0)<.01)throw Error('Sampel tidak valid');return v})}
function robustScore(ds:number[]){const sorted=[...ds].sort((a,b)=>a-b).slice(0,3),mean=sorted.reduce((a,b)=>a+b,0)/3;return mean<=.5?mean:(sorted[0]<=.43&&sorted[1]<=.47&&sorted[2]<=.80?sorted[1]:mean)}
function distance(a:number[],b:number[]){return Math.sqrt(a.reduce((s,x,i)=>s+(x-b[i])**2,0))}
function adaptiveTier(history:Array<{id:number|string;d:number;margin:number|null;probe:number[]}>,probeDistance:(a:number[],b:number[])=>number){
 const last=history[history.length-1];
 if(!last)return 0;
 if(last.d<=.50&&(last.margin===null||last.margin>=.07))return .50;
 const qualifies=(count:number,limit:number,margin:number)=>{
  const h=history.slice(-count);
  if(h.length!==count||!h.every(x=>x.id===last.id&&x.d<=limit&&x.margin!==null&&x.margin>=margin))return false;
  for(let i=0;i<h.length;i++)for(let j=i+1;j<h.length;j++){const d=probeDistance(h[i].probe,h[j].probe);if(!Number.isFinite(d)||d<.005||d>.35)return false}
  return true;
 };
 if(qualifies(2,.52,.10))return .52;
 if(qualifies(3,.55,.12))return .55;
 return 0;
}
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return response(405,{ok:false,error:'Metode tidak valid'});
 if(req.headers.get('origin')!==origin)return response(403,{ok:false,error:'Akses tidak diizinkan'});
 try{
  if(Number(req.headers.get('content-length')||0)>16000)return response(413,{ok:false,error:'Data terlalu besar'});
  const raw=await req.text();if(raw.length>16000)return response(413,{ok:false,error:'Data terlalu besar'});
  const body=JSON.parse(raw);if(!body||typeof body!=='object'||!actions.has(body.action)||typeof body.token!=='string'||body.token.length<16||body.token.length>512||!body.data||typeof body.data!=='object'||Array.isArray(body.data))return response(400,{ok:false,error:'Permintaan tidak valid'});
  const privateDiag=body.action==='event_diag'; const action=privateDiag?'event_scan':body.action,token=body.token,d=body.data;
  if(privateDiag&&(Date.now()>diagExpires||typeof d.diag!=='string'||!/^[a-f0-9]{64}$/.test(d.diag)||await sha256Hex(d.diag)!==diagHash||await sha256Hex(token)!==diagEventHash))return response(403,{ok:false,error:'Tautan diagnostik tidak berlaku'});let data:Record<string,string>={};let probes:number[][]|undefined;let gpsOk=false;let gps:Record<string,number>|undefined;
  if(action==='online_invite'||action==='online_invite_official')data={did:String(d.did||'').slice(0,128),event_id:String(d.event_id||'').slice(0,18),confirm:String(d.confirm||'').slice(0,16)};
  const gen2Requested=action==='event_scan'&&!privateDiag&&d.gen2==='yes';if(!gen2Requested&&raw.length>8192)return response(413,{ok:false,error:'Data terlalu besar'});
  if(action==='terminal_match'||action==='online_match'||action==='event_scan'||action==='ppg_scan'){
   if(gen2Requested){if(![3,5,10,15].includes(d.count)||typeof d.descriptors!=='string')return response(400,{ok:false,error:'Sampel tidak valid'});probes=vectors(d.descriptors,d.count)}else{if(typeof d.descriptors!=='string'||!(action==='event_scan'?[684,1368,2048]:[684,1368]).includes(d.descriptors.length))return response(400,{ok:false,error:'Sampel tidak valid'});probes=vectors(d.descriptors,d.descriptors.length===684?1:d.descriptors.length===1368?2:3);}if(action!=='event_scan'&&probes.length===2&&distance(probes[0],probes[1])>.55)return response(400,{ok:false,error:'Sampel tidak konsisten'});
   if(action==='event_scan'||action==='ppg_scan'){if(action==='ppg_scan'&&probes.length!==1)return response(400,{ok:false,error:'Sampel tidak valid'})}else if(action==='terminal_match')data={event_id:String(d.event_id||'').slice(0,18)};else {const g=d.gps;gpsOk=!!g&&typeof g.lat==='number'&&Number.isFinite(g.lat)&&Math.abs(g.lat)<=90&&typeof g.lng==='number'&&Number.isFinite(g.lng)&&Math.abs(g.lng)<=180&&typeof g.accuracy==='number'&&Number.isFinite(g.accuracy)&&g.accuracy>=0;if(gpsOk)gps={lat:g.lat,lng:g.lng,accuracy:g.accuracy};data={gps_ok:gpsOk?'yes':'no'}};
  }
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!key)return response(503,{ok:false,error:'Layanan belum tersedia'});
  if(action.startsWith('ppg_')){
   if(!/^[a-f0-9]{64}$/.test(token)||typeof d.entry!=='string'||!/^[a-f0-9]{64}$/.test(d.entry))return response(400,{ok:false,error:'Sesi PPG tidak valid'});
   const rpc=async(a:string,data:unknown)=>{const rr=await fetch(url+'/rest/v1/rpc/ubaid_face_ppg_shared_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_token:token,p_entry:d.entry,p_action:a,p_data:data})});const j=await rr.json();if(!rr.ok)throw Error('Pemrosesan PPG gagal');return j};
   if(action==='ppg_list'||action==='ppg_open'){const j=await rpc(action==='ppg_list'?'list':'open',action==='ppg_open'?{class:String(d.class||'').slice(0,80)}:{});return response(j.ok?200:403,j)}
   if(typeof d.session!=='string'||d.session.length<1||d.session.length>128)return response(400,{ok:false,error:'Sesi kelas tidak valid'});
   const result=await rpc('gallery',{session:d.session});if(!result.ok)return response(403,{ok:false,error:result.error||'Akses ditolak'});
   const gallery=Array.isArray(result.gallery)?result.gallery:[];
   const scores=gallery.map((p:{did:string;nama:string;role:string;template:string})=>({did:p.did,nama:p.nama,role:p.role,d:robustScore(vectors(p.template).map(t=>distance(probes![0],t)))})).sort((a:{d:number},b:{d:number})=>a.d-b.d);
   const best=scores[0],second=scores[1],match=!!best&&best.d<=.5&&(!second||second.d-best.d>=.07);
   if(!match)return response(200,{ok:true,match:false,empty:!gallery.length});
   const marked=await rpc('mark',{session:d.session,did:best.did,role:best.role});if(!marked.ok)return response(403,{ok:false,error:marked.error||'Absensi gagal'});
   return response(200,{ok:true,match:true,nama:marked.nama,role:marked.role,already:!!marked.already,review:!!marked.review});
  }
  if(action.startsWith('event_')){const ed={code:String(d.code||'').slice(0,4),confirm:String(d.confirm||'').slice(0,16),operator:typeof d.operator==='string'?d.operator.slice(0,512):'',selected:typeof d.selected==='string'?d.selected.slice(0,64):'',entry:typeof d.entry==='string'?d.entry.slice(0,64):'',gen2:gen2Requested?'yes':'no'};const rr=await fetch(url+'/rest/v1/rpc/ubaid_face_event_entry_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:ed})});const result=await rr.json();if(!rr.ok)return response(400,{ok:false,error:result.code==='P0001'?String(result.message).slice(0,160):'Permintaan tidak berhasil'});if(action==='event_scan'){
    if(!result.available)return response(200,{ok:true,available:false,match:false});
    const gallery=Array.isArray(result.gallery)?result.gallery:[];
    if(result.gen2_required&&!gen2Requested&&!privateDiag)return response(200,{ok:true,available:true,match:false,client_update:true});
    if(gen2Requested&&!result.gen2_required)return response(200,{ok:true,available:true,match:false,client_update:true});
    const people=gallery.map((p:{did?:string;hadir_id:number|null;nama:string;kelompok:string;status_hadir:string;template:string})=>({did:p.did,hadir_id:p.hadir_id,nama:p.nama,kelompok:p.kelompok,status_hadir:p.status_hadir,templates:vectors(p.template)}));
    const diagnosticRanks:Array<Array<{did:string|null;score:number}>>=[];
    if(gen2Requested&&result.gen2_required){
      const n=probes!.length,avg=(a:number[])=>a.reduce((x,y)=>x+y,0)/a.length;
      const candidates=people.map((p:any,i:number)=>{const g=typeof gallery[i].gen2_template==='string'?vectors(gallery[i].gen2_template,40):null;return {p,isGen2:!!g,ds:probes!.map(v=>g?robustScore([0,10,20,30].map(k=>avg(g.slice(k,k+10).map(t=>distance(v,t))))):robustScore(p.templates.map((t:number[])=>distance(v,t))))}});
      if(candidates.length<2)return response(200,{ok:true,available:true,match:false,empty:!candidates.length});
      const ranked=candidates.map(c=>({...c,score:avg(c.ds)})).sort((a,b)=>a.score-b.score),best=ranked[0],second=ranked[1],margin=second.score-best.score;
      const frameRanks=probes!.map((_v,i)=>{const r=candidates.map(c=>({did:c.p.did,score:c.ds[i]})).sort((a,b)=>a.score-b.score);return {did:r[0].did,score:r[0].score,margin:r[1].score-r[0].score}});
      const votes=frameRanks.filter(x=>x.did===best.p.did).length,distinct:number[]=[];
      frameRanks.forEach((r,i)=>{if(r.did===best.p.did&&r.score<=.5&&r.margin>=.07&&distinct.every(j=>{const d=distance(probes![i],probes![j]);return d>=.005&&d<=.35}))distinct.push(i)});
      const confirmed=best.score<=.5&&margin>=.07&&votes>=Math.ceil(n*.8)&&frameRanks.slice(-3).every(r=>r.did===best.p.did)&&distinct.length>=3;
      if(!confirmed)return response(200,{ok:true,available:true,match:false,empty:false,gen2:true});
      if(!best.isGen2)return response(200,{ok:true,available:true,match:false,needs_update:true});
      const person=best.p;
      if(!person.hadir_id){const add=await fetch(url+'/rest/v1/rpc/ubaid_face_event_entry_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:'event_register_match',p_token:token,p_data:{did:person.did}})});const saved=await add.json();if(!add.ok||!saved.ok||!saved.person?.hadir_id)return response(400,{ok:false,error:'Peserta belum dapat ditambahkan'});return response(200,{ok:true,available:true,match:true,gen2:true,person:saved.person});}
      return response(200,{ok:true,available:true,match:true,gen2:true,person:{hadir_id:person.hadir_id,nama:person.nama,kelompok:person.kelompok,status_hadir:person.status_hadir}});
    }
    const history=probes!.map(probe=>{const ranks=people.map((p:{hadir_id:number;templates:number[][];nama:string;kelompok:string;status_hadir:string})=>({p,d:robustScore(p.templates.map(t=>distance(probe,t)))})).sort((a:{d:number},b:{d:number})=>a.d-b.d);if(privateDiag)diagnosticRanks.push(ranks.slice(0,2).map((x:{p:{did?:string};d:number})=>({did:x.p.did??null,score:Math.round(x.d*1000)/1000})));const best=ranks[0],second=ranks[1];return best?{id:best.p.did??best.p.hadir_id,d:best.d,margin:second?second.d-best.d:null,probe,person:best.p}:null}).filter((x):x is NonNullable<typeof x>=>x!==null);
    const tier=history.length===probes!.length?adaptiveTier(history,distance):0,best=history.at(-1)?.person,match=!!best&&tier>0;
    if(privateDiag){
      if(!result.available||!gallery.length||history.length!==3)return response(400,{ok:false,error:'Diagnostik memerlukan tiga pemindaian dan galeri aktif'});
      console.info('UBAID_PRIVATE_DIAG '+JSON.stringify({session:diagHash.slice(0,12),frames:diagnosticRanks,tier:match?tier:0}));
      return response(200,{ok:true,diagnostic:true,frames:history.length});
    }
    if(!match){
      const last=history.at(-1);
      const same=!!last&&history.every(x=>x.id===last.id);
      const distanceBand=!last?'empty':last.d<=.50?'normal':last.d<=.52?'near':last.d<=.55?'relaxed':'over_limit';
      const marginBand=!last||last.margin===null?'unavailable':last.margin<.07?'ambiguous':last.margin<.10?'narrow':last.margin<.12?'moderate':'clear';
      const frameBand=history.length<2?'one_frame':history.some((x,i)=>history.slice(0,i).some(y=>distance(x.probe,y.probe)>.35))?'inconsistent':history.some((x,i)=>history.slice(0,i).some(y=>distance(x.probe,y.probe)<.005))?'too_similar':'distinct';
      console.info('UBAID_EVENT_SCAN_DIAG '+JSON.stringify({outcome:'no_match',distanceBand,marginBand,frameBand,sameCandidate:same,frames:history.length}));
      return response(200,{ok:true,available:true,match:false,empty:!gallery.length});
    }
    if(!best.hadir_id){if(!best.did)return response(400,{ok:false,error:'Identitas peserta tidak tersedia'});const add=await fetch(url+'/rest/v1/rpc/ubaid_face_event_entry_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:'event_register_match',p_token:token,p_data:{did:best.did}})});const saved=await add.json();if(!add.ok||!saved.ok||!saved.person?.hadir_id)return response(400,{ok:false,error:'Wajah dikenali, tetapi peserta belum dapat ditambahkan'});return response(200,{ok:true,available:true,match:true,tier,person:saved.person});}
    return response(200,{ok:true,available:true,match:true,tier,person:{hadir_id:best.hadir_id,nama:best.nama,kelompok:best.kelompok,status_hadir:best.status_hadir}});
   }return response(result.ok?200:403,result)}
  const r=await fetch(url+'/rest/v1/rpc/ubaid_face_match_pilot_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:data})});
  const j=await r.json();if(!r.ok)return response(400,{ok:false,error:j.code==='P0001'?String(j.message).slice(0,160):'Permintaan tidak berhasil'});
  if(!probes)return response(200,j);
  // The gallery exists solely inside the service response; never send templates to browsers.
  const gallery=Array.isArray(j.gallery)?j.gallery:[];
  const scores=gallery.map((p:{nama:string;kelompok:string;did:string;template:string})=>{const templates=vectors(p.template);const ds=probes!.map(v=>robustScore(templates.map(t=>distance(v,t))));return {nama:p.nama,kelompok:p.kelompok,did:p.did,d:Math.max(...ds)}}).sort((a:{d:number},b:{d:number})=>a.d-b.d);
  const best=scores[0],second=scores[1],match=!!best&&best.d<=.5&&(!second||second.d-best.d>=.07);
  let receipt=null,officialResult=null;if(match&&action==='online_match'&&j.record_required){const rr=await fetch(url+'/rest/v1/rpc/ubaid_face_match_pilot_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:'online_record',p_token:token,p_data:{nonce:j.nonce,gps_ok:gpsOk?'yes':'no',...(j.official&&gps?{gps}:{})}})});const recorded=await rr.json();if(!rr.ok||!recorded.ok)return response(400,{ok:false,error:'Verifikasi cocok tetapi hasil uji belum disimpan'});receipt=recorded.receipt;officialResult=recorded.official_result||null}return response(200,{ok:true,match,empty:!gallery.length,remaining:j.remaining, ...(match?{nama:best.nama,kelompok:best.kelompok,did:best.did}:{}),receipt,official_result:officialResult,pilot:!j.official});
 }catch{return response(400,{ok:false,error:'Permintaan tidak valid atau pemrosesan gagal'})}
});

