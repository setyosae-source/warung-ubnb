const origin = 'https://ubnb.pw';
const headers = {'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
const actions=new Set(['open','submit','people','invite','pending','approve','reject','remove']);
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return response(405,{ok:false,error:'Metode tidak valid'});
 if(req.headers.get('origin')!==origin)return response(403,{ok:false,error:'Akses tidak diizinkan'});
 try{
  const length=Number(req.headers.get('content-length')||0);
  if(length>8192)return response(413,{ok:false,error:'Data terlalu besar'});
  const raw=await req.text(); if(raw.length>8192)return response(413,{ok:false,error:'Data terlalu besar'});
  const body=JSON.parse(raw);
  if(!body||typeof body!=='object'||!actions.has(body.action)||typeof body.token!=='string'||body.token.length<16||body.token.length>512||!body.data||typeof body.data!=='object'||Array.isArray(body.data))return response(400,{ok:false,error:'Permintaan tidak valid'});
  const action=body.action,token=body.token,d=body.data;
  let data:Record<string,string>={};
  if(action==='submit'){
   if(d.consent!=='pilot-adult-v1'||d.model!=='face-api-0.22.2-128-f32le'||typeof d.template!=='string'||!/^[A-Za-z0-9+/]{2048}$/.test(d.template))return response(400,{ok:false,error:'Sampel tidak valid'});
   const bytes=Uint8Array.from(atob(d.template),c=>c.charCodeAt(0));
   if(bytes.length!==1536)return response(400,{ok:false,error:'Sampel tidak valid'});
   const view=new DataView(bytes.buffer);
   for(let j=0;j<3;j++){let norm=0;for(let i=0;i<128;i++){const n=view.getFloat32((j*128+i)*4,true);if(!Number.isFinite(n)||Math.abs(n)>5)return response(400,{ok:false,error:'Sampel tidak valid'});norm+=n*n}if(norm<.01||norm>100)return response(400,{ok:false,error:'Sampel tidak valid'})}
   data={consent:d.consent,model:d.model,template:d.template};
  } else if(action==='people')data={query:String(d.query||'').slice(0,80)};
  else if(action==='invite'||action==='remove')data={did:String(d.did||'').slice(0,128),confirm:d.confirm==='yes'?'yes':'no'};
  else if(action==='approve'||action==='reject')data={id:String(d.id||'').slice(0,36),confirm:d.confirm==='yes'?'yes':'no'};
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!key)return response(503,{ok:false,error:'Layanan belum tersedia'});
  const result=await fetch(url+'/rest/v1/rpc/ubaid_face_enrollment_service',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:data})});
  const bodyResult=await result.json();
  if(!result.ok)return response(result.status===401||result.status===403?403:400,{ok:false,error:bodyResult.code==='P0001'?String(bodyResult.message).slice(0,160):'Permintaan tidak berhasil'});
  return response(200,bodyResult);
 }catch{return response(400,{ok:false,error:'Permintaan tidak valid atau koneksi gagal'})}
});
