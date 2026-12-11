begin;
alter table private.ubaid_face_invite add column if not exists purpose text not null default 'face' check (purpose in ('face','profile'));
create table if not exists private.ubaid_dashboard_face_rollout(actor_did text primary key references public.jamaah_desa(did),enabled boolean not null default true);
alter table private.ubaid_dashboard_face_rollout enable row level security;
revoke all on private.ubaid_dashboard_face_rollout from public,anon,authenticated;
create or replace function public.ubaid_dashboard_face_service(p_action text,p_selected text,p_entry text,p_did text default null,p_query text default null,p_confirm text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_ text; target_ text; hdr jsonb; verified_ boolean; prof jsonb; scope_ text; manage_ boolean:=false; enrolled_ boolean; has_photo_ boolean; secret_ text; purpose_ text; nm text; grp text;
begin
 if coalesce(p_selected,'') !~ '^[a-f0-9]{64}$' or coalesce(p_entry,'') !~ '^[a-f0-9]{64}$' then return jsonb_build_object('ok',false,'error','Sesi Dashboard tidak valid.');end if;
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',p_selected,'x-ubnb-ppg-entry',p_entry)::text,true);
 actor_:=private.ppg_online_actor();
 if actor_ is null then return jsonb_build_object('ok',false,'error','Sesi Dashboard berakhir. Pilih nama kembali.');end if;
 if not exists(select 1 from private.ubaid_dashboard_face_rollout r where r.actor_did=actor_ and r.enabled) then return jsonb_build_object('ok',true,'available',false);end if;
 hdr:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 select e.verified into verified_ from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did
 where e.token_hash=encode(extensions.digest(coalesce(hdr->>'x-ubnb-ppg-entry',''),'sha256'),'hex') and e.did=actor_ and e.verified and l.method is not null and e.lock_updated_at=l.updated_at and e.expires_at>now();
 if not coalesce(verified_,false) then
  if p_action='status' then return jsonb_build_object('ok',true,'available',true,'verified',false);end if;
  return jsonb_build_object('ok',false,'error','Verifikasi Kunci Login diperlukan untuk registrasi wajah dan foto.');
 end if;
 prof:=public.dashboard_pengurus_profile(actor_);scope_:=prof->>'scope';
 if prof->>'ok'='true' then
  select exists(select 1 from private.ubaid_portal_member m join public.users u on u.id=m.user_id where m.enabled and ((scope_='Desa' and m.kelompok_scope is null and lower(u.username)='pengurus_desa') or (scope_ in ('PW1','PW2','PW3','PW4') and m.kelompok_scope=scope_ and u.role='pengurus_kelompok' and u.kelompok_scope=scope_))) into manage_;
 end if;
 if p_action='people' then
  if not manage_ then return jsonb_build_object('ok',false,'error','Akses pengurus UBAID diperlukan.');end if;
  if length(btrim(coalesce(p_query,'')))<2 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
  return jsonb_build_object('ok',true,'people',(select coalesce(jsonb_agg(x),'[]') from (select j.did,j.nama,j.kelompok_nama,exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled,exists(select 1 from private.ubaid_face_profile p join storage.objects o on o.bucket_id='ubaid-profile-private' and o.name=p.object_path where p.jamaah_did=j.did) has_photo from public.jamaah_desa j where j.status_sambung='Tetap' and j.tgl_meninggal is null and (scope_='Desa' or j.kelompok_nama=scope_) and position(lower(left(btrim(p_query),80)) in lower(j.nama))>0 order by j.nama limit 30) x));
 end if;
 target_:=coalesce(nullif(p_did,''),actor_);
 if target_<>actor_ and not manage_ then return jsonb_build_object('ok',false,'error','Daftarkan melalui akun jamaah bersangkutan.');end if;
 select j.nama,j.kelompok_nama into nm,grp from public.jamaah_desa j where j.did=target_ and j.status_sambung='Tetap' and j.tgl_meninggal is null and (target_=actor_ or scope_='Desa' or j.kelompok_nama=scope_);
 if not found then return jsonb_build_object('ok',false,'error','Jamaah tidak tersedia dalam lingkup Anda.');end if;
 select exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_),exists(select 1 from private.ubaid_face_profile p join storage.objects o on o.bucket_id='ubaid-profile-private' and o.name=p.object_path where p.jamaah_did=target_) into enrolled_,has_photo_;
 if p_action='status' then return jsonb_build_object('ok',true,'available',true,'verified',true,'nama',nm,'kelompok',grp,'enrolled',enrolled_,'has_photo',has_photo_,'can_manage',manage_);end if;
 if p_action not in ('register','replace','profile') or p_confirm is distinct from 'yes' then return jsonb_build_object('ok',false,'error','Konfirmasi registrasi diperlukan.');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubaid-face:'||target_,0));
 select exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_) into enrolled_;
 if p_action='register' and enrolled_ then return jsonb_build_object('ok',false,'error','Wajah sudah terdaftar. Pilih ubah wajah.');end if;
 if p_action in ('replace','profile') and not enrolled_ then return jsonb_build_object('ok',false,'error','Daftarkan wajah terlebih dahulu.');end if;
 if exists(select 1 from private.ubaid_face_invite i where i.jamaah_did=target_ and i.status='pending') then return jsonb_build_object('ok',false,'error','Pendaftaran sebelumnya masih menunggu penanganan pengurus.');end if;
 purpose_:=case when p_action='profile' then 'profile' else 'face' end;
 update private.ubaid_face_invite set status='revoked',reviewed_at=now(),reviewed_by='dashboard:'||actor_ where jamaah_did=target_ and status='invited';
 secret_:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ubaid_face_invite(jamaah_did,token_hash,created_by,purpose) values(target_,encode(extensions.digest(secret_,'sha256'),'hex'),'dashboard:'||actor_,purpose_);
 return jsonb_build_object('ok',true,'invite_token',secret_,'purpose',purpose_);
end $$;
revoke execute on function public.ubaid_dashboard_face_service(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ubaid_dashboard_face_service(text,text,text,text,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.ubaid_face_enrollment_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record; m private.ubaid_portal_member%rowtype; inv private.ubaid_face_invite%rowtype;
 did_ text; secret_ text; key_ text; nm text; grp text; data_ bytea; q text; photo_ text; old_photo_ text;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Permintaan tidak valid'; end if;
 if p_action in ('open','submit','submit_photo') then
  if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Tautan tidak valid'; end if;
  select * into inv from private.ubaid_face_invite where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
  if not found or inv.expires_at<now() or inv.status not in ('invited','pending') then raise exception 'Tautan tidak berlaku'; end if;
  select nama,kelompok_nama into nm,grp from public.jamaah_desa where did=inv.jamaah_did;
  if p_action='submit_photo' then
   if inv.status<>'invited' or inv.purpose<>'profile' then raise exception 'Tautan foto tidak berlaku';end if;
   if not exists(select 1 from private.ubaid_face_template t where t.jamaah_did=inv.jamaah_did) then raise exception 'Wajah belum terdaftar';end if;
   photo_:=nullif(p_data->>'photo_path','');
   if photo_ is null or p_data->>'photo_consent' is distinct from 'yes' or photo_ !~ '^[a-f0-9-]{36}[.]jpg$' then raise exception 'Foto profil tidak valid';end if;
   select object_path into old_photo_ from private.ubaid_face_profile where jamaah_did=inv.jamaah_did;
   insert into private.ubaid_face_profile(jamaah_did,object_path,consent_at) values(inv.jamaah_did,photo_,now()) on conflict(jamaah_did) do update set object_path=excluded.object_path,consent_at=excluded.consent_at;
   update private.ubaid_face_invite set status='approved',consent_at=now(),submitted_at=now(),reviewed_at=now(),reviewed_by='auto:profile-invite' where id=inv.id;
   inv.status:='approved';
  elsif p_action='submit' then
   if inv.purpose<>'face' then raise exception 'Tautan hanya untuk foto profil';end if;
   if inv.status<>'invited' then raise exception 'Pendaftaran sudah dikirim';end if;
   if p_data->>'consent' is distinct from 'pilot-adult-v1' or p_data->>'model' is distinct from 'face-api-0.22.2-128-f32le' then raise exception 'Persetujuan dan model tidak valid';end if;
   if length(coalesce(p_data->>'template',''))<>2048 then raise exception 'Ukuran sampel tidak valid';end if;
   data_:=decode(p_data->>'template','base64');
   if octet_length(data_)<>1536 then raise exception 'Ukuran sampel tidak valid';end if;
   select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
   photo_:=nullif(p_data->>'photo_path','');
   if photo_ is not null and (p_data->>'photo_consent' is distinct from 'yes' or photo_ !~ '^[a-f0-9-]{36}\.jpg$') then raise exception 'Foto profil tidak valid';end if;
   -- The invitation is already verified and individually bound. No operator approval step.
   insert into private.ubaid_face_template values(inv.jamaah_did,extensions.pgp_sym_encrypt_bytea(data_,key_,'cipher-algo=aes256,compress-algo=0'),'face-api-0.22.2-128-f32le',3,'pilot-adult-v1',now(),'auto:verified-invite')
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,approved_at=excluded.approved_at,approved_by=excluded.approved_by;
   if photo_ is not null then
    select object_path into old_photo_ from private.ubaid_face_profile where jamaah_did=inv.jamaah_did;
    insert into private.ubaid_face_profile(jamaah_did,object_path,consent_at) values(inv.jamaah_did,photo_,now())
    on conflict(jamaah_did) do update set object_path=excluded.object_path,consent_at=excluded.consent_at;
   end if;
   update private.ubaid_face_invite set encrypted_template=null,status='approved',consent_at=now(),submitted_at=now(),reviewed_at=now(),reviewed_by='auto:verified-invite' where id=inv.id;
   inv.status:='approved';
  end if;
  return jsonb_build_object('ok',true,'nama',nm,'kelompok',grp,'status',inv.status,'purpose',inv.purpose,'old_photo_path',old_photo_);
 end if;
 select * into s from private.dk_attendance_session_row(p_token);
 if not found then raise exception 'Silakan login kembali';end if;
 select * into m from private.ubaid_portal_member where user_id=s.legacy_user_id and enabled;
 if not found then raise exception 'Akses pengurus diperlukan';end if;
 if p_action='people' then
  q:=left(btrim(coalesce(p_data->>'query','')),80);
  if length(q)<2 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
  return jsonb_build_object('ok',true,'people',(select coalesce(jsonb_agg(x),'[]') from (
   select j.did,j.nama,j.kelompok_nama,exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) as enrolled,exists(select 1 from private.ubaid_face_profile p where p.jamaah_did=j.did) as has_photo
   from public.jamaah_desa j where (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)
    and position(lower(q) in lower(j.nama))>0 and exists(select 1 from private.ubnb_absen_id a where a.jamaah_did=j.did and a.retired_at is null)
   order by j.nama limit 30) x));
 elsif p_action='invite' then
  select j.did,j.nama into did_,nm from public.jamaah_desa j where j.did=p_data->>'did' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope) and exists(select 1 from private.ubnb_absen_id a where a.jamaah_did=j.did and a.retired_at is null);
  if did_ is null then raise exception 'Jamaah tidak tersedia dalam lingkup Anda';end if;
  perform pg_advisory_xact_lock(hashtextextended('ubaid-face:'||did_,0));
  if exists(select 1 from private.ubaid_face_invite where jamaah_did=did_ and status='pending') then raise exception 'Pendaftaran sebelumnya menunggu persetujuan';end if;
  update private.ubaid_face_invite set status='revoked',reviewed_at=now(),reviewed_by=s.username where jamaah_did=did_ and status='invited';
  secret_:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.ubaid_face_invite(jamaah_did,token_hash,created_by) values(did_,encode(extensions.digest(secret_,'sha256'),'hex'),s.username);
  return jsonb_build_object('ok',true,'invite_token',secret_,'nama',nm);
 elsif p_action='pending' then
  return jsonb_build_object('ok',true,'requests',(select coalesce(jsonb_agg(x),'[]') from (
   select i.id,j.nama,j.kelompok_nama,i.submitted_at from private.ubaid_face_invite i join public.jamaah_desa j on j.did=i.jamaah_did where i.status='pending' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope) order by i.submitted_at desc limit 100) x));
 elsif p_action in ('photo','remove_photo') then
  select j.did into did_ from public.jamaah_desa j where j.did=p_data->>'did' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope);
  if did_ is null then raise exception 'Jamaah tidak ditemukan dalam lingkup Anda';end if;
  select object_path into photo_ from private.ubaid_face_profile where jamaah_did=did_;
  if p_action='remove_photo' then
   if p_data->>'confirm' is distinct from 'yes' then raise exception 'Konfirmasi wajib';end if;
   delete from private.ubaid_face_profile where jamaah_did=did_;
  end if;
  return jsonb_build_object('ok',true,'photo_path',photo_);
 elsif p_action='remove' then
  if p_data->>'confirm' is distinct from 'yes' then raise exception 'Konfirmasi penghapusan wajib';end if;
  select j.did into did_ from public.jamaah_desa j where j.did=p_data->>'did' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope);
  if did_ is null then raise exception 'Jamaah tidak ditemukan dalam lingkup Anda';end if;
  perform pg_advisory_xact_lock(hashtextextended('ubaid-face:'||did_,0));
  delete from private.ubaid_face_template where jamaah_did=did_;
  update private.ubaid_face_invite set status='revoked',encrypted_template=null,reviewed_at=now(),reviewed_by=s.username where jamaah_did=did_ and status in ('invited','pending','approved');
  return jsonb_build_object('ok',true);
 elsif p_action in ('approve','reject') then
  select i.* into inv from private.ubaid_face_invite i join public.jamaah_desa j on j.did=i.jamaah_did where i.id::text=p_data->>'id' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope) for update of i;
  if not found or inv.status<>'pending' then raise exception 'Pendaftaran tidak ditemukan atau sudah diproses';end if;
  if p_action='approve' then
   if p_data->>'confirm' is distinct from 'yes' then raise exception 'Verifikasi peserta dan persetujuan wajib';end if;
   insert into private.ubaid_face_template values(inv.jamaah_did,inv.encrypted_template,'face-api-0.22.2-128-f32le',3,'pilot-adult-v1',now(),s.username)
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,approved_at=excluded.approved_at,approved_by=excluded.approved_by;
  end if;
  update private.ubaid_face_invite set status=case p_action when 'approve' then 'approved' else 'rejected' end,encrypted_template=null,reviewed_at=now(),reviewed_by=s.username where id=inv.id;
  return jsonb_build_object('ok',true);
 end if;
 raise exception 'Tindakan tidak dikenal';
end$function$
;
revoke execute on function public.ubaid_face_enrollment_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ubaid_face_enrollment_service(text,text,jsonb) to service_role;

do $$ declare did_ text:='4075'; s text:=encode(extensions.gen_random_bytes(32),'hex'); e text:=encode(extensions.gen_random_bytes(32),'hex'); j jsonb; before_ bytea; photo text:=gen_random_uuid()::text||'.jpg'; tok text; begin
 insert into private.ppg_review_session(token_hash,did,expires_at) values(encode(extensions.digest(s,'sha256'),'hex'),did_,now()+interval '15 minutes');
 insert into private.ppg_online_entry(token_hash,selected_hash,did,module,verified,lock_updated_at,expires_at) select encode(extensions.digest(e,'sha256'),'hex'),encode(extensions.digest(s,'sha256'),'hex'),did_,'ppg',true,l.updated_at,now()+interval '15 minutes' from private.ubnb_login_lock l where l.did=did_;
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',s,'x-ubnb-ppg-entry',e)::text,true);
 j:=public.ubaid_dashboard_face_service('status',s,e,null,null,null);if j->>'available' is distinct from 'false' then raise exception 'Rollout not restricted: %',j;end if;
 insert into private.ubaid_dashboard_face_rollout(actor_did) values(did_);
 j:=public.ubaid_dashboard_face_service('status',s,e,null,null,null);if j->>'verified' is distinct from 'true' or j->>'enrolled' is distinct from 'true' then raise exception 'Status failed';end if;
 j:=public.ubaid_dashboard_face_service('register',s,e,null,null,'yes');if j->>'ok' is distinct from 'false' then raise exception 'Existing template replacement not protected';end if;
 select encrypted_template into before_ from private.ubaid_face_template where jamaah_did=did_;
 j:=public.ubaid_dashboard_face_service('profile',s,e,null,null,'yes');if j->>'ok' is distinct from 'true' then raise exception 'Profile grant failed: %',j;end if;tok:=j->>'invite_token';
 j:=public.ubaid_face_enrollment_service('open',tok,'{}');if j->>'purpose' is distinct from 'profile' then raise exception 'Grant type failed';end if;
 j:=public.ubaid_face_enrollment_service('submit_photo',tok,jsonb_build_object('photo_path',photo,'photo_consent','yes'));
 if j->>'status' is distinct from 'approved' or not exists(select 1 from private.ubaid_face_profile where jamaah_did=did_ and object_path=photo) or (select encrypted_template from private.ubaid_face_template where jamaah_did=did_) is distinct from before_ then raise exception 'Photo-only failed';end if;
 begin perform public.ubaid_face_enrollment_service('submit_photo',tok,jsonb_build_object('photo_path',photo,'photo_consent','yes'));raise exception 'Reuse unexpectedly accepted' using errcode='XX000';exception when raise_exception then null;end;
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',s)::text,true);
 j:=public.ubaid_dashboard_face_service('profile',s,repeat('f',64),null,null,'yes');if j->>'ok' is distinct from 'false' then raise exception 'Unverified session accepted';end if;
 if has_function_privilege('anon','public.ubaid_dashboard_face_service(text,text,text,text,text,text)','execute') or has_function_privilege('authenticated','public.ubaid_dashboard_face_service(text,text,text,text,text,text)','execute') then raise exception 'RPC exposed';end if;
end $$;
rollback;
