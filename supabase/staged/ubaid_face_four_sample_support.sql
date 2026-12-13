alter table private.ubaid_face_template drop constraint ubaid_face_template_sample_count_check;
alter table private.ubaid_face_template add constraint ubaid_face_template_sample_count_check check(sample_count in (3,4));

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
   if length(coalesce(p_data->>'template','')) not in (2048,2732) then raise exception 'Ukuran sampel tidak valid';end if;
   data_:=decode(p_data->>'template','base64');
   if octet_length(data_) not in (1536,2048) then raise exception 'Ukuran sampel tidak valid';end if;
   select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
   photo_:=nullif(p_data->>'photo_path','');
   if photo_ is not null and (p_data->>'photo_consent' is distinct from 'public-v1' or photo_ !~ '^jamaah/ubaid-[a-f0-9-]{36}[.]jpg$') then raise exception 'Foto profil tidak valid';end if;
   -- The invitation is already verified and individually bound. No operator approval step.
   insert into private.ubaid_face_template values(inv.jamaah_did,extensions.pgp_sym_encrypt_bytea(data_,key_,'cipher-algo=aes256,compress-algo=0'),'face-api-0.22.2-128-f32le',(octet_length(data_)/512)::smallint,(case when minor_ then 'family-guardian-v1' else 'pilot-adult-v1' end),now(),'auto:verified-invite')
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,sample_count=excluded.sample_count,approved_at=excluded.approved_at,approved_by=excluded.approved_by,consent_version=excluded.consent_version;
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
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,sample_count=excluded.sample_count,approved_at=excluded.approved_at,approved_by=excluded.approved_by;
  end if;
  update private.ubaid_face_invite set status=case p_action when 'approve' then 'approved' else 'rejected' end,encrypted_template=null,reviewed_at=now(),reviewed_by=s.username where id=inv.id;
  return jsonb_build_object('ok',true);
 end if;
 raise exception 'Tindakan tidak dikenal';
end$function$
