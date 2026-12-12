CREATE OR REPLACE FUNCTION public.ubaid_dashboard_face_service(p_action text, p_selected text, p_entry text, p_did text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_confirm text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_ text; target_ text; hdr jsonb; verified_ boolean; prof jsonb; scope_ text; manage_ boolean:=false; enrolled_ boolean; has_photo_ boolean; secret_ text; purpose_ text; nm text; grp text; family_ bigint; actor_group_ text; actor_adult_ boolean; target_minor_ boolean; same_family_ boolean; family_rows_ jsonb; head_ text; spouse_ text;
begin
 if coalesce(p_selected,'') !~ '^[a-f0-9]{64}$' or coalesce(p_entry,'') !~ '^[a-f0-9]{64}$' then return jsonb_build_object('ok',false,'error','Sesi Dashboard tidak valid.');end if;
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',p_selected,'x-ubnb-ppg-entry',p_entry)::text,true);
 actor_:=private.ppg_online_actor();
 if actor_ is null then return jsonb_build_object('ok',false,'error','Sesi Dashboard berakhir. Pilih nama kembali.');end if;
 if exists(select 1 from private.ubaid_dashboard_face_rollout r where r.actor_did=actor_ and not r.enabled) then return jsonb_build_object('ok',true,'available',false);end if;
 select keluarga_id,kelompok_nama,coalesce(tgl_lahir<=current_date-interval '18 years',false) into family_,actor_group_,actor_adult_ from public.jamaah_desa where did=actor_ and kelompok_nama in ('PW1','PW2','PW3','PW4') and status_sambung='Tetap' and tgl_meninggal is null;
 if not found then return jsonb_build_object('ok',false,'error','Akun tidak aktif.');end if;
 hdr:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 select e.verified into verified_ from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did
 where e.token_hash=encode(extensions.digest(coalesce(hdr->>'x-ubnb-ppg-entry',''),'sha256'),'hex') and e.did=actor_ and e.verified and l.method is not null and e.lock_updated_at=l.updated_at and e.expires_at>now();
 if not coalesce(verified_,false) then
  if p_action='status' then return jsonb_build_object('ok',true,'available',true,'verified',false);end if;
  return jsonb_build_object('ok',false,'error','Verifikasi Kunci Login diperlukan untuk registrasi wajah dan foto.');
 end if;
 prof:=public.dashboard_pengurus_profile(actor_);scope_:=prof->>'scope';
 if prof->>'ok'='true' and exists(select 1 from private.ubaid_dashboard_face_rollout r where r.actor_did=actor_ and r.enabled) then
  select exists(select 1 from private.ubaid_portal_member m join public.users u on u.id=m.user_id where m.enabled and ((scope_='Desa' and m.kelompok_scope is null and lower(u.username)='pengurus_desa') or (scope_ in ('PW1','PW2','PW3','PW4') and m.kelompok_scope=scope_ and u.role='pengurus_kelompok' and u.kelompok_scope=scope_))) into manage_;
 end if;
 if p_action='people' then
  if not manage_ then return jsonb_build_object('ok',false,'error','Akses pengurus UBAID diperlukan.');end if;
  if length(btrim(coalesce(p_query,'')))<2 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
  return jsonb_build_object('ok',true,'people',(select coalesce(jsonb_agg(x),'[]') from (select j.did,j.nama,j.kelompok_nama,exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled,(nullif(btrim(j.foto_url),'') is not null) has_photo from public.jamaah_desa j where j.status_sambung='Tetap' and j.tgl_meninggal is null and (scope_='Desa' or j.kelompok_nama=scope_) and position(lower(left(btrim(p_query),80)) in lower(j.nama))>0 order by j.nama limit 30) x));
 end if;
 target_:=coalesce(nullif(p_did,''),actor_);
 select exists(select 1 from public.jamaah_desa j where j.did=target_ and family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_) into same_family_;
 if target_<>actor_ and not same_family_ and not manage_ then return jsonb_build_object('ok',false,'error','Daftarkan melalui akun jamaah bersangkutan.');end if;
 select j.nama,j.kelompok_nama,coalesce(j.tgl_lahir>current_date-interval '18 years',true) into nm,grp,target_minor_ from public.jamaah_desa j where j.did=target_ and (j.status_sambung='Tetap' or (same_family_ and j.status_sambung='Pindah Sementara')) and j.tgl_meninggal is null and (target_=actor_ or same_family_ or scope_='Desa' or j.kelompok_nama=scope_);
 if not found then return jsonb_build_object('ok',false,'error','Jamaah tidak tersedia dalam lingkup Anda.');end if;
 select exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_),exists(select 1 from public.jamaah_desa j where j.did=target_ and nullif(btrim(j.foto_url),'') is not null) into enrolled_,has_photo_;
 if p_action='status' then
 -- Match the recorded family head, then explicit spouse override or a unique candidate.
 select h.did into head_ from public.keluarga f join public.jamaah_desa h on h.did=f.jamaah_did where f.id=family_ and h.keluarga_id=family_ and h.kelompok_nama=actor_group_;
 if head_ is null then
  select case when count(*)=1 then min(h.did) end into head_ from public.keluarga f join public.jamaah_desa h on h.keluarga_id=f.id and lower(btrim(h.nama))=lower(btrim(f.nama_kk)) where f.id=family_ and h.kelompok_nama=actor_group_;
 end if;
 select case when count(distinct case when o.suami_did=head_ then o.istri_did else o.suami_did end)=1 then min(case when o.suami_did=head_ then o.istri_did else o.suami_did end) end into spouse_ from private.jamaah_spouse_override o where o.aktif and (o.suami_did=head_ or o.istri_did=head_);
 if spouse_ is null then
  select case when count(*)=1 then min(j.did) end into spouse_ from public.jamaah_desa j join public.jamaah_desa h on h.did=head_ where j.keluarga_id=family_ and j.kelompok_nama=actor_group_ and j.did<>head_ and j.status_sambung in ('Tetap','Pindah Sementara') and j.tgl_meninggal is null and j.status_nikah='Menikah' and h.status_nikah='Menikah' and j.jenis_kelamin<>h.jenis_kelamin;
 end if;
 select coalesce(jsonb_agg(to_jsonb(x)-'sort_rank'-'sort_age' order by x.sort_rank,x.sort_age nulls last,x.nama,x.did),'[]'::jsonb) into family_rows_ from (
 select j.did,j.nama,j.kelompok_nama,(j.did=actor_) is_self, j.status_sambung,case when j.did=head_ then 'Kepala keluarga' when j.did=spouse_ then 'Pendamping' else null end as family_role,case when j.did=head_ then 0 when j.did=spouse_ then 1 else 2 end as sort_rank,j.tgl_lahir as sort_age,
 exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled,
 nullif(btrim(j.foto_url),'') is not null has_photo,
 coalesce(j.tgl_lahir>current_date-interval '18 years',true) guardian_required,
 (j.tgl_lahir is not null and (j.tgl_lahir<=current_date-interval '18 years' or actor_adult_)) can_register
 from public.jamaah_desa j where j.status_sambung in ('Tetap','Pindah Sementara') and j.tgl_meninggal is null and (j.did=actor_ or (family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_))) x;
 return jsonb_build_object('ok',true,'available',true,'verified',true,'nama',nm,'kelompok',grp,'enrolled',enrolled_,'has_photo',has_photo_,'can_manage',manage_,'family',family_rows_);
 end if;
 if p_action not in ('register','replace','profile') or p_confirm is distinct from 'yes' then return jsonb_build_object('ok',false,'error','Konfirmasi registrasi diperlukan.');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubaid-face:'||target_,0));
 select exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_) into enrolled_;
 if p_action='register' and enrolled_ then return jsonb_build_object('ok',false,'error','Wajah sudah terdaftar. Pilih ubah wajah.');end if;
 if p_action='replace' and not enrolled_ then return jsonb_build_object('ok',false,'error','Daftarkan wajah terlebih dahulu.');end if;
 if exists(select 1 from private.ubaid_face_invite i where i.jamaah_did=target_ and i.status='pending') then return jsonb_build_object('ok',false,'error','Pendaftaran sebelumnya masih menunggu penanganan pengurus.');end if;
 if target_minor_ and not (same_family_ and actor_adult_ and target_<>actor_ and exists(select 1 from public.jamaah_desa j where j.did=target_ and j.tgl_lahir is not null)) then return jsonb_build_object('ok',false,'error','Untuk anak, orang tua atau wali dewasa dalam keluarga harus login dan mendampingi.');end if;
 purpose_:=case when p_action='profile' then 'profile' else 'face' end;
 update private.ubaid_face_invite set status='revoked',reviewed_at=now(),reviewed_by='dashboard:'||actor_ where jamaah_did=target_ and status='invited';
 secret_:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ubaid_face_invite(jamaah_did,token_hash,created_by,purpose,guardian_did) values(target_,encode(extensions.digest(secret_,'sha256'),'hex'),'dashboard:'||actor_,purpose_,case when target_minor_ then actor_ else null end);
 return jsonb_build_object('ok',true,'invite_token',secret_,'purpose',purpose_);
end $function$
;
CREATE OR REPLACE FUNCTION public.ubaid_face_enrollment_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record; m private.ubaid_portal_member%rowtype; inv private.ubaid_face_invite%rowtype;
 did_ text; secret_ text; key_ text; nm text; grp text; data_ bytea; q text; photo_ text; old_photo_ text; minor_ boolean; photo_url_ text; guardian_valid_ boolean;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Permintaan tidak valid'; end if;
 if p_action in ('open','submit','submit_photo') then
  if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Tautan tidak valid'; end if;
  select * into inv from private.ubaid_face_invite where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
  if not found or inv.expires_at<now() or inv.status not in ('invited','pending') then raise exception 'Tautan tidak berlaku'; end if;
  select nama,kelompok_nama,coalesce(tgl_lahir>current_date-interval '18 years',true),foto_url into nm,grp,minor_,photo_url_ from public.jamaah_desa where did=inv.jamaah_did and (status_sambung='Tetap' or (status_sambung='Pindah Sementara' and inv.created_by like 'dashboard:%')) and tgl_meninggal is null for update;
  if not found then raise exception 'Peserta tidak aktif';end if;
  if minor_ then
   select exists(select 1 from public.jamaah_desa c join public.jamaah_desa g on c.keluarga_id=g.keluarga_id and c.kelompok_nama=g.kelompok_nama where c.did=inv.jamaah_did and c.tgl_lahir is not null and g.did=inv.guardian_did and g.did<>c.did and g.tgl_lahir<=current_date-interval '18 years' and g.status_sambung='Tetap' and g.tgl_meninggal is null) into guardian_valid_;
   if not guardian_valid_ then raise exception 'Orang tua atau wali dewasa harus mendampingi';end if;
  end if;
  if p_action='submit_photo' then
   if inv.status<>'invited' or inv.purpose<>'profile' then raise exception 'Tautan foto tidak berlaku';end if;
   photo_:=nullif(p_data->>'photo_path','');
   if photo_ is null or p_data->>'photo_consent' is distinct from 'public-v1' or photo_ !~ '^jamaah/ubaid-[a-f0-9-]{36}[.]jpg$' then raise exception 'Foto profil tidak valid';end if;
   if minor_ and p_data->>'guardian_consent' is distinct from 'yes' then raise exception 'Persetujuan wali diperlukan';end if;
   if not exists(select 1 from storage.objects where bucket_id='jamaah-foto' and name=photo_) then raise exception 'Foto belum tersimpan';end if;
   update public.jamaah_desa set foto_url='https://skltbmcrqutevmtcxqxj.supabase.co/storage/v1/object/public/jamaah-foto/'||photo_ where did=inv.jamaah_did;
   update private.ubaid_face_invite set status='approved',consent_at=now(),submitted_at=now(),reviewed_at=now(),reviewed_by='auto:profile-invite' where id=inv.id;
   inv.status:='approved';
  elsif p_action='submit' then
   if inv.purpose<>'face' then raise exception 'Tautan hanya untuk foto profil';end if;
   if inv.status<>'invited' then raise exception 'Pendaftaran sudah dikirim';end if;
   if p_data->>'consent' is distinct from (case when minor_ then 'family-guardian-v1' else 'pilot-adult-v1' end) or p_data->>'model' is distinct from 'face-api-0.22.2-128-f32le' then raise exception 'Persetujuan dan model tidak valid';end if;
   if length(coalesce(p_data->>'template',''))<>2048 then raise exception 'Ukuran sampel tidak valid';end if;
   data_:=decode(p_data->>'template','base64');
   if octet_length(data_)<>1536 then raise exception 'Ukuran sampel tidak valid';end if;
   select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
   photo_:=nullif(p_data->>'photo_path','');
   if photo_ is not null and (p_data->>'photo_consent' is distinct from 'public-v1' or photo_ !~ '^jamaah/ubaid-[a-f0-9-]{36}[.]jpg$') then raise exception 'Foto profil tidak valid';end if;
   -- The invitation is already verified and individually bound. No operator approval step.
   insert into private.ubaid_face_template values(inv.jamaah_did,extensions.pgp_sym_encrypt_bytea(data_,key_,'cipher-algo=aes256,compress-algo=0'),'face-api-0.22.2-128-f32le',3,(case when minor_ then 'family-guardian-v1' else 'pilot-adult-v1' end),now(),'auto:verified-invite')
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,approved_at=excluded.approved_at,approved_by=excluded.approved_by,consent_version=excluded.consent_version;
   if photo_ is not null then
    if nullif(btrim(photo_url_),'') is not null then raise exception 'Foto profil sudah tersedia. Gunakan ubah foto profil.';end if;
   if not exists(select 1 from storage.objects where bucket_id='jamaah-foto' and name=photo_) then raise exception 'Foto belum tersimpan';end if;
   update public.jamaah_desa set foto_url='https://skltbmcrqutevmtcxqxj.supabase.co/storage/v1/object/public/jamaah-foto/'||photo_ where did=inv.jamaah_did;
   end if;
   update private.ubaid_face_invite set encrypted_template=null,status='approved',consent_at=now(),submitted_at=now(),reviewed_at=now(),reviewed_by='auto:verified-invite' where id=inv.id;
   inv.status:='approved';
  end if;
  return jsonb_build_object('ok',true,'nama',nm,'kelompok',grp,'status',inv.status,'purpose',inv.purpose,'old_photo_path',old_photo_,'guardian_required',minor_,'has_photo',nullif(btrim(photo_url_),'') is not null);
 end if;
 select * into s from private.dk_attendance_session_row(p_token);
 if not found then raise exception 'Silakan login kembali';end if;
 select * into m from private.ubaid_portal_member where user_id=s.legacy_user_id and enabled;
 if not found then raise exception 'Akses pengurus diperlukan';end if;
 if p_action='people' then
  q:=left(btrim(coalesce(p_data->>'query','')),80);
  if length(q)<2 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
  return jsonb_build_object('ok',true,'people',(select coalesce(jsonb_agg(x),'[]') from (
   select j.did,j.nama,j.kelompok_nama,exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) as enrolled,(nullif(btrim(j.foto_url),'') is not null) as has_photo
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
  if p_action='remove_photo' then raise exception 'Kelola foto profil melalui Database Perwira';end if;
  select foto_url into photo_url_ from public.jamaah_desa where did=did_;
  return jsonb_build_object('ok',true,'photo_url',photo_url_);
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
