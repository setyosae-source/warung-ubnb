const origin='https://ubnb.pw',bucket='jamaah-foto';
const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type, cache-control, pragma','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
const response=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers});
const actions=new Set(['open','submit','submit_photo','dashboard_face','people','invite','pending','approve','reject','remove','photo','remove_photo']);
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return response(405,{ok:false,error:'Metode tidak valid'});
 if(req.headers.get('origin')!==origin)return response(403,{ok:false,error:'Akses tidak diizinkan'});
 let uploaded:string|undefined,committed=false,photoSkipped=false;
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!key)return response(503,{ok:false,error:'Layanan belum tersedia'});
 const auth={Authorization:'Bearer '+key,apikey:key};
 async function erase(path:string){if(!/^jamaah\/ubaid-[a-f0-9-]{36}\.jpg$/.test(path))return;try{await fetch(url+'/storage/v1/object/'+bucket,{method:'DELETE',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[path]})})}catch{}}
 async function rpc(action:string,token:string,data:Record<string,string>={}){const r=await fetch(url+'/rest/v1/rpc/ubaid_face_enrollment_service',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({p_action:action,p_token:token,p_data:data})});const j=await r.json();if(!r.ok)throw Object.assign(new Error(j.code==='P0001'?String(j.message).slice(0,160):'Permintaan tidak berhasil'),{definitive:true});return j}
 try{
  const length=Number(req.headers.get('content-length')||0);if(length>245000)return response(413,{ok:false,error:'Data terlalu besar'});
  const raw=await req.text();if(raw.length>245000)return response(413,{ok:false,error:'Data terlalu besar'});
  const body=JSON.parse(raw);if(!body||typeof body!=='object'||!actions.has(body.action)||typeof body.token!=='string'||body.token.length<16||body.token.length>512||!body.data||typeof body.data!=='object'||Array.isArray(body.data))return response(400,{ok:false,error:'Permintaan tidak valid'});
  const action=body.action,token=body.token,d=body.data;let data:Record<string,string>={};
  if(action==='dashboard_face'){
   if(!['status','people','register','replace','profile'].includes(d.action)||typeof d.entry!=='string'||!/^[a-f0-9]{64}$/.test(d.entry)||!/^[a-f0-9]{64}$/.test(token))return response(400,{ok:false,error:'Sesi Dashboard tidak valid'});
   const r=await fetch(url+'/rest/v1/rpc/ubaid_dashboard_face_service',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({p_action:d.action,p_selected:token,p_entry:d.entry,p_did:typeof d.did==='string'?d.did.slice(0,128):null,p_query:typeof d.query==='string'?d.query.slice(0,80):null,p_confirm:d.confirm==='yes'?'yes':null})});const result=await r.json();if(!r.ok)return response(400,{ok:false,error:'Permintaan Dashboard gagal'});return response(result.ok?200:403,result);
  }
  if(action==='submit'||action==='submit_photo'){
   if(action==='submit'){
   if(!['pilot-adult-v1','family-guardian-v1'].includes(d.consent)||d.model!=='face-api-0.22.2-128-f32le'||typeof d.template!=='string'||![2048,2732].includes(d.template.length)||!/^[A-Za-z0-9+/]+={0,2}$/.test(d.template))return response(400,{ok:false,error:'Sampel tidak valid'});
   const bytes=Uint8Array.from(atob(d.template),c=>c.charCodeAt(0));if(![1536,2048].includes(bytes.length))return response(400,{ok:false,error:'Sampel tidak valid'});
   const view=new DataView(bytes.buffer);for(let j=0;j<bytes.length/512;j++){let norm=0;for(let i=0;i<128;i++){const n=view.getFloat32((j*128+i)*4,true);if(!Number.isFinite(n)||Math.abs(n)>5)return response(400,{ok:false,error:'Sampel tidak valid'});norm+=n*n}if(norm<.01||norm>100)return response(400,{ok:false,error:'Sampel tidak valid'})}
   data={consent:d.consent,model:d.model,template:d.template};
   if(d.gen2_template!==undefined){
    if(typeof d.gen2_template!=='string'||d.gen2_template.length!==27308||!/^[A-Za-z0-9+/]+={0,2}$/.test(d.gen2_template))return response(400,{ok:false,error:'Sampel Gen2 tidak valid'});
    const g=Uint8Array.from(atob(d.gen2_template),c=>c.charCodeAt(0));if(g.length!==20480||bytes.length!==2048)return response(400,{ok:false,error:'Empat tahap Gen2 diperlukan'});
    const gd=new DataView(g.buffer);for(let j=0;j<40;j++){let norm=0;for(let i=0;i<128;i++){const n=gd.getFloat32((j*128+i)*4,true);if(!Number.isFinite(n)||Math.abs(n)>5)return response(400,{ok:false,error:'Sampel Gen2 tidak valid'});norm+=n*n}if(norm<.01||norm>100)return response(400,{ok:false,error:'Sampel Gen2 tidak valid'})}
    for(const [j,k] of [0,20,30,10].entries()){for(let i=0;i<512;i++)if(bytes[j*512+i]!==g[k*512+i])return response(400,{ok:false,error:'Sampel Gen2 tidak konsisten'});}
    data.gen2_template=d.gen2_template;
   }
   }else if(!d.photo||d.photo_consent!=='public-v1')return response(400,{ok:false,error:'Persetujuan foto profil diperlukan'});
   if(d.photo!==undefined&&d.photo!==''){
    if(d.photo_consent!=='public-v1'||typeof d.photo!=='string'||d.photo.length>200000||!/^[A-Za-z0-9+/]+={0,2}$/.test(d.photo))return response(400,{ok:false,error:'Foto profil tidak valid'});
    const pic=Uint8Array.from(atob(d.photo),c=>c.charCodeAt(0));if(pic.length<100||pic.length>150000||pic[0]!==255||pic[1]!==216||pic[pic.length-2]!==255||pic[pic.length-1]!==217)return response(400,{ok:false,error:'Foto JPEG tidak valid'});
    const invitation=await rpc('open',token);if(invitation.status!=='invited'||(action==='submit_photo'&&invitation.purpose!=='profile')||(action==='submit'&&invitation.purpose!=='face'))return response(400,{ok:false,error:'Tautan telah digunakan'});
    if(invitation.guardian_required&&d.guardian_consent!=='yes')return response(400,{ok:false,error:'Persetujuan wali diperlukan'});
    if(action==='submit'&&invitation.has_photo){photoSkipped=true;}else{
    uploaded='jamaah/ubaid-'+crypto.randomUUID()+'.jpg';const r=await fetch(url+'/storage/v1/object/'+bucket+'/'+uploaded,{method:'POST',headers:{...auth,'Content-Type':'image/jpeg','x-upsert':'false'},body:pic});if(!r.ok){uploaded=undefined;return response(503,{ok:false,error:'Foto tidak dapat disimpan'})}
    data.photo_path=uploaded;data.photo_consent='public-v1';data.guardian_consent=d.guardian_consent==='yes'?'yes':'no';
    }
   }
  }else if(action==='people')data={query:String(d.query||'').slice(0,80)};
  else if(['invite','remove','photo','remove_photo'].includes(action))data={did:String(d.did||'').slice(0,128),confirm:d.confirm==='yes'?'yes':'no'};
  else if(action==='approve'||action==='reject')data={id:String(d.id||'').slice(0,36),confirm:d.confirm==='yes'?'yes':'no'};
  const result=await rpc(action,token,data);committed=true;
  // Existing profile image is retained until the new profile is committed; legacy objects are not purged.
  
  delete result.old_photo_path;delete result.photo_path;if(photoSkipped)result.photo_skipped=true;return response(200,result);
 }catch(e){if(uploaded&&!committed&&(e as {definitive?:boolean})?.definitive)await erase(uploaded);return response(400,{ok:false,error:e instanceof Error?e.message:'Permintaan tidak valid atau koneksi gagal'})}
});

