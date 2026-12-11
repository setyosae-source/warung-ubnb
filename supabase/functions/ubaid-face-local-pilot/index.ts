const origin='https://ubnb.pw';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST'||req.headers.get('origin')!==origin)return response(403,{ok:false,error:'Akses tidak diizinkan'});
 try{
  const raw=await req.text();if(raw.length>1024)return response(413,{ok:false,error:'Permintaan terlalu besar'});
  const body=JSON.parse(raw);if(!body||typeof body.token!=='string'||!/^[a-f0-9]{64}$/.test(body.token))return response(400,{ok:false,error:'Tautan pilot tidak valid'});
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!key)return response(503,{ok:false,error:'Layanan belum tersedia'});
  const r=await fetch(url+'/rest/v1/rpc/ubaid_face_local_pilot_snapshot',{method:'POST',headers:{Authorization:'Bearer '+key,apikey:key,'Content-Type':'application/json'},body:JSON.stringify({p_token:body.token})});const j=await r.json();
  if(!r.ok)return response(j.code==='P0001'?403:503,{ok:false,error:j.code==='P0001'?String(j.message).slice(0,120):'Layanan belum tersedia'});
  if(!Array.isArray(j.gallery)||j.gallery.length!==1)return response(503,{ok:false,error:'Data pilot tidak valid'});
  return response(200,j);
 }catch{return response(400,{ok:false,error:'Permintaan tidak valid'})}
});
