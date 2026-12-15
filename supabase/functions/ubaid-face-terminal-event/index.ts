const origin='https://ubnb.pw';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
const actions=new Set(['events','issue','issue_official','receipts','snapshot','sync']);
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST'||req.headers.get('origin')!==origin)return response(403,{ok:false,error:'Akses tidak diizinkan'});
 try{
  if(Number(req.headers.get('content-length')||0)>16000)return response(413,{ok:false,error:'Data terlalu besar'});
  const raw=await req.text();if(raw.length>16000)return response(413,{ok:false,error:'Data terlalu besar'});
  const body=JSON.parse(raw);if(!body||!actions.has(body.action)||typeof body.token!=='string'||body.token.length<16||body.token.length>512||!body.data||typeof body.data!=='object'||Array.isArray(body.data))return response(400,{ok:false,error:'Permintaan tidak valid'});
  const action=body.action,token=body.token,d=body.data;let data:Record<string,unknown>={};
  if(['issue','issue_official','receipts'].includes(action))data={event_id:String(d.event_id||'').slice(0,18),confirm:d.confirm==='supervised'?'supervised':'no'};
  if(action==='snapshot')data={gen2_protocol:d.gen2_protocol==='2'?'2':'1'};
  if(action==='sync'){if(!Array.isArray(d.receipts)||d.receipts.length>50)return response(400,{ok:false,error:'Antrean tidak valid'});data={receipts:d.receipts.map((x:Record<string,unknown>)=>({id:String(x?.id||'').slice(0,36),did:String(x?.did||'').slice(0,128),captured_at:String(x?.captured_at||'').slice(0,40),gen2:x?.gen2===2?2:0}))}}
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!key)return response(503,{ok:false,error:'Layanan belum tersedia'});
  const r=await fetch(url+'/rest/v1/rpc/ubaid_face_terminal_event_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:data})});const j=await r.json();
  if(!r.ok)return response(j.code==='P0001'?403:503,{ok:false,error:j.code==='P0001'?String(j.message).slice(0,150):'Layanan belum tersedia'});
  if(action==='snapshot'&&(!Array.isArray(j.gallery)||j.gallery.length>1000))return response(503,{ok:false,error:'Data peserta tidak valid'});
  return response(200,j)
 }catch{return response(400,{ok:false,error:'Permintaan tidak valid'})}
});
