-- UBAID FACE Gen2 - PW4 only; OFF until coordinated activation.
alter table private.ubaid_face_template add column if not exists gen2_encrypted bytea, add column if not exists gen2_at timestamptz;
create table if not exists private.ubaid_gen2_pilot(scope text primary key check(scope='PW4'),enabled boolean not null default false,enabled_at timestamptz);
alter table private.ubaid_gen2_pilot enable row level security;
revoke all on private.ubaid_gen2_pilot from public,anon,authenticated;
insert into private.ubaid_gen2_pilot(scope,enabled) values('PW4',false) on conflict(scope) do nothing;
create or replace function private.ubaid_gen2_live(p_scope text) returns boolean language sql stable set search_path='' as $$ select coalesce((select enabled from private.ubaid_gen2_pilot where scope=p_scope),false) $$;
revoke all on function private.ubaid_gen2_live(text) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.ubaid_face_enrollment_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record; m private.ubaid_portal_member%rowtype; inv private.ubaid_face_invite%rowtype;
 did_ text; secret_ text; key_ text; nm text; grp text; data_ bytea; q text; photo_ text; old_photo_ text; minor_ boolean; photo_url_ text; guardian_valid_ boolean; gen2_ bytea; gen2_required_ boolean:=false;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Permintaan tidak valid'; end if;
 if p_action in ('open','submit','submit_photo') then
  if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Tautan tidak valid'; end if;
  select * into inv from private.ubaid_face_invite where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
  if not found or inv.expires_at<now() or inv.status not in ('invited','pending') then raise exception 'Tautan tidak berlaku'; end if;
  select nama,kelompok_nama,coalesce(tgl_lahir>current_date-interval '18 years',true),foto_url into nm,grp,minor_,photo_url_ from public.jamaah_desa where did=inv.jamaah_did and (status_sambung='Tetap' or (status_sambung='Pindah Sementara' and inv.created_by like 'dashboard:%')) and tgl_meninggal is null for update;
  if not found then raise exception 'Peserta tidak aktif';end if;
  gen2_required_:=private.ubaid_gen2_live(grp) and inv.purpose='face';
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
   if gen2_required_ then
    if length(coalesce(p_data->>'gen2_template',''))<>27308 then raise exception 'Registrasi Gen2 diperlukan: 40 sampel';end if;
    gen2_:=decode(p_data->>'gen2_template','base64');if octet_length(gen2_)<>20480 then raise exception 'Ukuran sampel Gen2 tidak valid';end if;
   elsif p_data ? 'gen2_template' then raise exception 'Gen2 hanya tersedia untuk PW4';end if;
   photo_:=nullif(p_data->>'photo_path','');
   if photo_ is not null and (p_data->>'photo_consent' is distinct from 'public-v1' or photo_ !~ '^jamaah/ubaid-[a-f0-9-]{36}[.]jpg$') then raise exception 'Foto profil tidak valid';end if;
   -- The invitation is already verified and individually bound. No operator approval step.
   insert into private.ubaid_face_template values(inv.jamaah_did,extensions.pgp_sym_encrypt_bytea(data_,key_,'cipher-algo=aes256,compress-algo=0'),'face-api-0.22.2-128-f32le',(octet_length(data_)/512)::smallint,(case when minor_ then 'family-guardian-v1' else 'pilot-adult-v1' end),now(),'auto:verified-invite')
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,sample_count=excluded.sample_count,approved_at=excluded.approved_at,approved_by=excluded.approved_by,consent_version=excluded.consent_version;
   if gen2_required_ then
    update private.ubaid_face_template set gen2_encrypted=extensions.pgp_sym_encrypt_bytea(gen2_,key_,'cipher-algo=aes256,compress-algo=0'),gen2_at=approved_at where jamaah_did=inv.jamaah_did;
   else update private.ubaid_face_template set gen2_encrypted=null,gen2_at=null where jamaah_did=inv.jamaah_did;end if;
   if photo_ is not null then
    if nullif(btrim(photo_url_),'') is not null then raise exception 'Foto profil sudah tersedia. Gunakan ubah foto profil.';end if;
   if not exists(select 1 from storage.objects where bucket_id='jamaah-foto' and name=photo_) then raise exception 'Foto belum tersimpan';end if;
   update public.jamaah_desa set foto_url='https://skltbmcrqutevmtcxqxj.supabase.co/storage/v1/object/public/jamaah-foto/'||photo_ where did=inv.jamaah_did;
   end if;
   update private.ubaid_face_invite set encrypted_template=null,status='approved',consent_at=now(),submitted_at=now(),reviewed_at=now(),reviewed_by='auto:verified-invite' where id=inv.id;
   inv.status:='approved';
  end if;
  return jsonb_build_object('ok',true,'nama',nm,'kelompok',grp,'status',inv.status,'purpose',inv.purpose,'old_photo_path',old_photo_,'guardian_required',minor_,'gen2_required',gen2_required_,'needs_update',gen2_required_ and inv.status='invited' and exists(select 1 from private.ubaid_face_template t where t.jamaah_did=inv.jamaah_did and (t.gen2_encrypted is null or t.gen2_at is distinct from t.approved_at)),'has_photo',nullif(btrim(photo_url_),'') is not null);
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
   on conflict(jamaah_did) do update set encrypted_template=excluded.encrypted_template,sample_count=excluded.sample_count,approved_at=excluded.approved_at,approved_by=excluded.approved_by,gen2_encrypted=null,gen2_at=null;
  end if;
  update private.ubaid_face_invite set status=case p_action when 'approve' then 'approved' else 'rejected' end,encrypted_template=null,reviewed_at=now(),reviewed_by=s.username where id=inv.id;
  return jsonb_build_object('ok',true);
 end if;
 raise exception 'Tindakan tidak dikenal';
end$function$;

CREATE OR REPLACE FUNCTION public.ubaid_dashboard_face_service(p_action text, p_selected text, p_entry text, p_did text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_confirm text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_ text; target_ text; hdr jsonb; verified_ boolean; manage_scopes_ text[]; owner_ boolean:=false; manage_ boolean:=false; enrolled_ boolean; has_photo_ boolean; secret_ text; purpose_ text; nm text; grp text; family_ bigint; actor_group_ text; actor_adult_ boolean; target_minor_ boolean; same_family_ boolean; family_rows_ jsonb; head_ text; spouse_ text;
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
 -- Owner and active MT/Penerobos assignments only; Desa covers PW1-PW4 for enrollment.
 owner_:=exists(select 1 from private.ubnb_pin_recovery_admin a where a.did=actor_);
 select coalesce(array_agg(distinct case when p.level='desa' then 'Desa' else p.kelompok_nama end),array[]::text[]) into manage_scopes_
 from public.ubnb_pengurus p
 where p.did=actor_ and p.aktif and ((p.level='desa' and p.dapukan in ('MT Desa','Penerobos Desa')) or (p.level='kelompok' and p.dapukan in ('MT Kelompok','Penerobos Klp') and p.kelompok_nama in ('PW1','PW2','PW3','PW4')));
 if owner_ then manage_scopes_:=array['Desa']::text[];end if;
 manage_:=cardinality(manage_scopes_)>0;
 if p_action='people' then
  if not manage_ then return jsonb_build_object('ok',false,'error','Akses pengurus UBAID diperlukan.');end if;
  if length(btrim(coalesce(p_query,'')))<2 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
  return jsonb_build_object('ok',true,'people',(select coalesce(jsonb_agg(x),'[]') from (select j.did,j.nama,j.kelompok_nama,exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled, (private.ubaid_gen2_live(j.kelompok_nama) and exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did and (t.gen2_encrypted is null or t.gen2_at is distinct from t.approved_at))) needs_update, (private.ubaid_gen2_live(j.kelompok_nama) and exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did and t.gen2_encrypted is not null and t.gen2_at=t.approved_at)) gen2_ready,(nullif(btrim(j.foto_url),'') is not null) has_photo, coalesce(j.tgl_lahir>current_date-interval '18 years',true) guardian_required, (j.tgl_lahir is not null and (j.tgl_lahir<=current_date-interval '18 years' or (actor_adult_ and family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_ and j.did<>actor_))) can_register, (owner_ or j.did=actor_ or (family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_)) can_profile from public.jamaah_desa j where j.status_sambung='Tetap' and j.tgl_meninggal is null and j.kelompok_nama in ('PW1','PW2','PW3','PW4') and ('Desa'=any(manage_scopes_) or j.kelompok_nama=any(manage_scopes_)) and position(lower(left(btrim(p_query),80)) in lower(j.nama))>0 order by j.nama limit 30) x));
 end if;
 target_:=coalesce(nullif(p_did,''),actor_);
 select exists(select 1 from public.jamaah_desa j where j.did=target_ and family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_) into same_family_;
 if target_<>actor_ and not same_family_ and not manage_ then return jsonb_build_object('ok',false,'error','Daftarkan melalui akun jamaah bersangkutan.');end if;
 select j.nama,j.kelompok_nama,coalesce(j.tgl_lahir>current_date-interval '18 years',true) into nm,grp,target_minor_ from public.jamaah_desa j where j.did=target_ and (j.status_sambung='Tetap' or (same_family_ and j.status_sambung='Pindah Sementara')) and j.tgl_meninggal is null and (target_=actor_ or same_family_ or (j.kelompok_nama in ('PW1','PW2','PW3','PW4') and ('Desa'=any(manage_scopes_) or j.kelompok_nama=any(manage_scopes_))));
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
 exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled, (private.ubaid_gen2_live(j.kelompok_nama) and exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did and (t.gen2_encrypted is null or t.gen2_at is distinct from t.approved_at))) needs_update, (private.ubaid_gen2_live(j.kelompok_nama) and exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did and t.gen2_encrypted is not null and t.gen2_at=t.approved_at)) gen2_ready,
 nullif(btrim(j.foto_url),'') is not null has_photo,
 coalesce(j.tgl_lahir>current_date-interval '18 years',true) guardian_required,
 (j.tgl_lahir is not null and (j.tgl_lahir<=current_date-interval '18 years' or actor_adult_)) can_register
 from public.jamaah_desa j where j.status_sambung in ('Tetap','Pindah Sementara') and j.tgl_meninggal is null and (j.did=actor_ or (family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_))) x;
 return jsonb_build_object('ok',true,'available',true,'verified',true,'nama',nm,'kelompok',grp,'enrolled',enrolled_,'needs_update',private.ubaid_gen2_live(grp) and enrolled_ and not exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_ and t.gen2_encrypted is not null and t.gen2_at=t.approved_at),'has_photo',has_photo_,'can_manage',manage_,'manage_scopes',to_jsonb(manage_scopes_),'family',family_rows_);
 end if;
 if p_action='profile' and target_<>actor_ and not same_family_ and not owner_ then return jsonb_build_object('ok',false,'error','Akses bantuan pengurus hanya untuk registrasi biometrik wajah.');end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.ubaid_face_event_entry_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k public.ubnb_kegiatan%rowtype; m private.ubaid_portal_member%rowtype; s record; actor_ text; entry_verified_ boolean; did_ text; secret_ text; code_ text; key_ text; rows_ jsonb; n_ int; hash_ text; grant_id_ uuid; scope_ text; session_hash_ text; h_ public.ubnb_kegiatan_hadir%rowtype; j_ record;
begin
 if jsonb_typeof(p_data) is distinct from 'object' or length(coalesce(p_token,'')) not between 16 and 512 then return jsonb_build_object('ok',false,'error','Tautan tidak valid');end if;
 select ev.* into k from public.ubnb_kegiatan ev where ev.public_token=p_token and ev.status='aktif' and ev.tanggal=(now() at time zone 'Asia/Jakarta')::date and ev.absen_public;
 if not found then return jsonb_build_object('ok',true,'available',false);end if;
 scope_:=case when k.scope_level='kelompok' then coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,'')) else null end;
 if k.scope_level='kelompok' and scope_ is null then return jsonb_build_object('ok',true,'available',false);end if;
 if p_action='event_status' then return jsonb_build_object('ok',true,'available',true,'online','online'=any(k.mode),'scan_first','online'=any(k.mode),'gen2',private.ubaid_gen2_live(scope_),'terminal','terminal'=any(k.mode));end if;
 if p_action='event_register_match' then
  if not coalesce('online'=any(k.mode),false) then raise exception 'Absen online tidak tersedia';end if;
  select * into k from public.ubnb_kegiatan where id=k.id and public_token=p_token and status='aktif' and absen_public and tanggal=(now() at time zone 'Asia/Jakarta')::date and 'online'=any(mode) for update;
  if not found then raise exception 'Acara tidak aktif';end if;
  scope_:=case when k.scope_level='kelompok' then coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,'')) else null end;
  did_:=p_data->>'did';
  select j.did,j.nama,j.nama_kk,j.kelompok_nama into j_ from public.jamaah_desa j join private.ubaid_face_template t on t.jamaah_did=j.did where j.did=did_ and j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and ((k.scope_level='kelompok' and scope_ is not null and j.kelompok_nama=scope_) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4')));
  if not found then raise exception 'Peserta tidak tersedia dalam lingkup acara';end if;
  if private.ubaid_gen2_live(scope_) and not exists(select 1 from private.ubaid_face_template t where t.jamaah_did=did_ and t.gen2_encrypted is not null and t.gen2_at=t.approved_at) then raise exception 'Perbarui biometrik wajah untuk meningkatkan akurasi';end if;
  insert into public.ubnb_kegiatan_hadir(kegiatan_id,jamaah_did,jamaah_nama,jamaah_kk,status_hadir,input_by,input_via,catatan)
  values(k.id,j_.did,j_.nama,j_.nama_kk,'tidak_hadir','public-link','self','Ditambahkan saat identifikasi biometrik online.')
  on conflict(kegiatan_id,jamaah_did) do nothing;
  get diagnostics n_=row_count;
  if n_>0 then update public.ubnb_kegiatan set peserta_wajib_count=(select count(*) from public.ubnb_kegiatan_hadir where kegiatan_id=k.id),updated_at=now() where id=k.id;end if;
  select * into h_ from public.ubnb_kegiatan_hadir where kegiatan_id=k.id and jamaah_did=did_;
  return jsonb_build_object('ok',true,'person',jsonb_build_object('hadir_id',h_.id,'nama',h_.jamaah_nama,'kelompok',j_.kelompok_nama,'status_hadir',h_.status_hadir));
 end if;
 if p_action='event_scan' then
  if not coalesce('online'=any(k.mode),false) then raise exception 'Absen online tidak tersedia';end if;
  hash_:=encode(extensions.digest('event-scan:'||p_token,'sha256'),'hex');
  insert into private.ubaid_face_terminal_test_rate(token_hash,last_attempt_at) values(hash_,now())
  on conflict(token_hash) do update set last_attempt_at=excluded.last_attempt_at where private.ubaid_face_terminal_test_rate.last_attempt_at<now()-interval '1 second';
  get diagnostics n_=row_count;if n_=0 then raise exception 'Tunggu sebentar sebelum mencoba lagi';end if;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]'::jsonb) into rows_ from (
    select j.did,h.id as hadir_id,j.nama,j.kelompok_nama as kelompok,coalesce(h.status_hadir,'tidak_hadir') as status_hadir,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template,case when private.ubaid_gen2_live(scope_) and p_data->>'gen2'='yes' and t.gen2_at=t.approved_at then encode(extensions.pgp_sym_decrypt_bytea(t.gen2_encrypted,key_),'base64') else null end as gen2_template
      from public.jamaah_desa j join private.ubaid_face_template t on t.jamaah_did=j.did left join public.ubnb_kegiatan_hadir h on h.kegiatan_id=k.id and h.jamaah_did=j.did
     where j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and (scope_ is null or j.kelompok_nama=scope_) and (h.id is not null or ((k.scope_level='kelompok' and scope_ is not null and j.kelompok_nama=scope_) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4')))) order by j.did limit 1001
  ) x;
  if jsonb_array_length(rows_)>1000 then raise exception 'Kapasitas scan online terlampaui; gunakan nama atau kode';end if;
  return jsonb_build_object('ok',true,'available',true,'gen2_required',private.ubaid_gen2_live(scope_),'gallery',rows_);
 end if;
 if p_action='event_terminal' then
  if not coalesce('terminal'=any(k.mode),false) or p_data->>'confirm' is distinct from 'supervised' then raise exception 'Terminal tidak aktif atau belum dikonfirmasi';end if;
  if coalesce(p_data->>'operator','') !~ '^[a-f0-9]{64}$' then raise exception 'Buka terminal melalui Dashboard Kelompok dengan akun pengurus';end if;
  session_hash_:=encode(extensions.digest(p_data->>'operator','sha256'),'hex');
  if not private.ubaid_face_calendar_operator(session_hash_,k.id) then raise exception 'Verifikasi PIN atau hak akses pengurus diperlukan; buka kembali Dashboard Kelompok';end if;
  select * into s from private.dk_attendance_session_row(p_data->>'operator');
  if not found then raise exception 'Sesi pengurus berakhir';end if;
  secret_:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.ubaid_face_terminal_grant(token_hash,operator_user_id,kelompok_scope,event_id,official) values(encode(extensions.digest(secret_,'sha256'),'hex'),s.legacy_user_id,scope_,k.id,true) returning id into grant_id_;
  insert into private.ubaid_face_calendar_grant(grant_id,session_hash) values(grant_id_,session_hash_);
  return jsonb_build_object('ok',true,'grant',secret_,'event',k.acara_nama,'expires_in',7200,'official',true);
 end if;
 if p_action not in ('event_invite','event_person_status') or not coalesce('online'=any(k.mode),false) then raise exception 'Absen online tidak tersedia';end if;
 -- Legacy person-specific invitation remains restricted to explicitly approved pilot events.
 select pm.* into m from private.ubaid_portal_member pm join private.ubaid_face_event_rollout r on r.operator_user_id=pm.user_id where r.event_id=k.id and r.enabled and pm.enabled;
 if not found then return jsonb_build_object('ok',true,'available',false);end if;
 code_:=p_data->>'code';
 if coalesce(code_,'') !~ '^[0-9]{4}$' then raise exception 'ID absen harus 4 digit';end if;
 select j.did into did_ from private.ubnb_absen_id a join public.jamaah_desa j on j.did=a.jamaah_did join public.ubnb_kegiatan_hadir h on h.jamaah_did=j.did and h.kegiatan_id=k.id join private.ubaid_face_template t on t.jamaah_did=j.did where a.absen_code=code_ and a.retired_at is null and j.status_sambung='Tetap' and j.tgl_meninggal is null and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope);
 if did_ is null then return jsonb_build_object('ok',true,'available',false);end if;
 if p_action='event_person_status' then return jsonb_build_object('ok',true,'available',true);end if;
 if p_data->>'confirm' is distinct from 'official' then raise exception 'Konfirmasi absensi resmi diperlukan';end if;
 perform pg_advisory_xact_lock(hashtextextended('ubaid-event-link:'||k.id||':'||did_,0));
 if (select count(*) from private.ubaid_face_online_test t where t.event_id=k.id and t.jamaah_did=did_ and t.created_by='event-link' and t.expires_at>now())>=3 then raise exception 'Terlalu banyak percobaan; tunggu lima menit';end if;
 secret_:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ubaid_face_online_test(token_hash,jamaah_did,created_by,event_id,operator_user_id,kelompok_scope,gps_required,official,expires_at) values(encode(extensions.digest(secret_,'sha256'),'hex'),did_,'event-link',k.id,m.user_id,m.kelompok_scope,true,true,now()+interval '5 minutes');
 return jsonb_build_object('ok',true,'available',true,'test_token',secret_);
end $function$;

CREATE OR REPLACE FUNCTION public.ubaid_face_terminal_event_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record; m private.ubaid_portal_member%rowtype; g private.ubaid_face_terminal_grant%rowtype; k public.ubnb_kegiatan%rowtype;
 event_ bigint; secret_ text; key_ text; event_key_ text; event_name_ text; rows_ jsonb; receipts_ jsonb:='[]'; item jsonb; rid uuid; did_ text; captured_ timestamptz; accepted_ int; allowed_ boolean; applied_ boolean; prior_status_ text;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Permintaan tidak valid';end if;
 if p_action in ('events','issue','issue_official','receipts') then
  select * into s from private.dk_attendance_session_row(p_token);
  if not found then raise exception 'Login Portal UBAID diperlukan';end if;
  select * into m from private.ubaid_portal_member where user_id=s.legacy_user_id and enabled;
  if not found then raise exception 'Akses pengurus diperlukan';end if;
  if p_action='events' then
   return jsonb_build_object('ok',true,'events',(select coalesce(jsonb_agg(x),'[]') from (
    select ev.id,ev.acara_nama,ev.tanggal,ev.scope_kelompok,ev.scope_level,
     (select count(*) from public.ubnb_kegiatan_hadir h join private.ubaid_face_template t on t.jamaah_did=h.jamaah_did join public.jamaah_desa j on j.did=h.jamaah_did where h.kegiatan_id=ev.id and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)) enrolled
    from public.ubnb_kegiatan ev where ev.status='aktif' and ev.tanggal=(now() at time zone 'Asia/Jakarta')::date and 'terminal'=any(ev.mode)
     and (m.kelompok_scope is null or ev.scope_level in ('desa','daerah') or coalesce(ev.scope_kelompok,ev.kelompok)=m.kelompok_scope)
    order by ev.id limit 50) x));
  end if;
  if coalesce(p_data->>'event_id','') !~ '^[0-9]{1,18}$' then raise exception 'Acara tidak valid';end if;
  event_:=(p_data->>'event_id')::bigint;
  select * into k from public.ubnb_kegiatan ev where ev.id=event_ and (m.kelompok_scope is null or ev.scope_level in ('desa','daerah') or coalesce(ev.scope_kelompok,ev.kelompok)=m.kelompok_scope);
  if not found then raise exception 'Acara tidak tersedia dalam lingkup Anda';end if;
  if p_action='receipts' then
   return jsonb_build_object('ok',true,'count',(select count(*) from private.ubaid_face_terminal_pilot_receipt r join public.jamaah_desa j on j.did=r.jamaah_did where r.event_id=event_ and not r.official and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)),'official_count',(select count(*) from private.ubaid_face_terminal_pilot_receipt r join public.jamaah_desa j on j.did=r.jamaah_did where r.event_id=event_ and r.official and r.result='accepted' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)),'review_count',(select count(*) from private.ubaid_face_terminal_pilot_receipt r join public.jamaah_desa j on j.did=r.jamaah_did where r.event_id=event_ and r.result='review_required' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)));
  end if;
  if k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false) then raise exception 'Terminal acara belum aktif';end if;
  if p_action='issue_official' and p_data->>'confirm' is distinct from 'supervised' then raise exception 'Konfirmasi pengawasan pengurus diperlukan';end if;
  secret_:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.ubaid_face_terminal_grant(token_hash,operator_user_id,kelompok_scope,event_id,official) values(encode(extensions.digest(secret_,'sha256'),'hex'),m.user_id,m.kelompok_scope,event_,p_action='issue_official');
  return jsonb_build_object('ok',true,'grant',secret_,'event',k.acara_nama,'expires_in',7200,'official',p_action='issue_official');
 end if;
 if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Izin terminal tidak valid';end if;
 select * into g from private.ubaid_face_terminal_grant where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null;
 if not found then raise exception 'Izin terminal tidak berlaku';end if;
 if g.v2_actor is not null and not exists(select 1 from private.ubaid_attendance_v2_device d join private.ppg_online_entry e on e.token_hash=d.entry_hash and e.did=d.actor_did join private.ubnb_login_lock l on l.did=d.actor_did where d.grant_id=g.id and d.actor_did=g.v2_actor and d.released_at is null and d.scope in ('Desa','PW1','PW2','PW3','PW4') and d.event_id=g.event_id and g.kelompok_scope is not distinct from case when d.scope='Desa' then null else d.scope end and e.verified and e.expires_at>now() and e.lock_updated_at=l.updated_at and exists(select 1 from private.ubaid_attendance_v2_scopes(d.actor_did) ss where ss.scope=d.scope)) then raise exception 'Akses terminal V2 berakhir atau dicabut';end if;
 if exists(select 1 from private.ubaid_face_calendar_grant cg where cg.grant_id=g.id) then
  if not exists(select 1 from private.ubaid_face_calendar_grant cg where cg.grant_id=g.id and private.ubaid_face_calendar_operator(cg.session_hash,g.event_id)) then raise exception 'Sesi atau hak akses pengurus berakhir; antrean tetap tersimpan';end if;
 elsif g.operator_user_id is not null and not exists(select 1 from private.ubaid_portal_member pm where pm.user_id=g.operator_user_id and pm.enabled and pm.kelompok_scope is not distinct from g.kelompok_scope) then raise exception 'Akses pengurus dicabut';end if;
 if g.event_id is not null then
  select * into k from public.ubnb_kegiatan where id=g.event_id;
  if not found then raise exception 'Acara tidak tersedia';end if;
  if g.v2_actor is not null and (k.scope_level is distinct from case when g.kelompok_scope is null then 'desa' else 'kelompok' end or k.scope_kelompok is distinct from g.kelompok_scope) then raise exception 'Lingkup acara berubah';end if;
  if exists(select 1 from private.ubaid_face_calendar_grant cg where cg.grant_id=g.id) and (g.kelompok_scope is distinct from (case when k.scope_level='kelompok' then coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,'')) else null end)) then raise exception 'Lingkup acara berubah';end if;
  event_key_:=case when g.official then 'official:' else 'event:' end||g.event_id;event_name_:=k.acara_nama;
 else event_key_:='pilot:'||g.id;event_name_:='Simulasi offline pribadi';end if;
 if p_action='snapshot' then
  if g.official and private.ubaid_gen2_live(g.kelompok_scope) and p_data->>'gen2_protocol' is distinct from '2' then raise exception 'Perbarui aplikasi Terminal untuk menggunakan biometrik Gen2';end if;
  if g.expires_at<=now() then raise exception 'Izin pengenalan berakhir';end if;
  if g.event_id is not null and (k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false)) then raise exception 'Acara tidak aktif';end if;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]') into rows_ from (
   select j.did,j.nama,j.kelompok_nama as kelompok,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template,case when g.official and private.ubaid_gen2_live(g.kelompok_scope) and t.gen2_at=t.approved_at then encode(extensions.pgp_sym_decrypt_bytea(t.gen2_encrypted,key_),'base64') else null end as gen2_template
   from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did
   where j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and ((g.personal_did is not null and j.did=g.personal_did) or (g.event_id is not null and (exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=g.event_id and h.jamaah_did=j.did) or (g.official and ((k.scope_level='kelompok' and j.kelompok_nama=coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,''))) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4'))))))) order by j.did limit 1000) x;
  return jsonb_build_object('ok',true,'event_key',event_key_,'event_name',event_name_,'official',g.official,'gen2_required',g.official and private.ubaid_gen2_live(g.kelompok_scope),'expires_at',g.expires_at,'sync_until',g.sync_until,'server_time',now(),'gallery',rows_);
 elsif p_action='sync' then
  if g.sync_until<=now() then raise exception 'Masa sinkronisasi berakhir';end if;
  if jsonb_typeof(p_data->'receipts') is distinct from 'array' or jsonb_array_length(p_data->'receipts')>50 then raise exception 'Antrean tidak valid';end if;
  for item in select value from jsonb_array_elements(p_data->'receipts') loop
   begin
    rid:=(item->>'id')::uuid;did_:=item->>'did';captured_:=(item->>'captured_at')::timestamptz;
    if rid is null or did_ is null or captured_ is null then raise exception 'Invalid receipt';end if;
    if captured_<g.created_at-interval '5 seconds' or captured_>g.expires_at+interval '5 seconds' or captured_>now()+interval '1 minute' then
     receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Waktu di luar izin'));continue;
    end if;
    select exists(select 1 from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where j.did=did_ and (g.v2_actor is null or (j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and j.kelompok_nama in ('PW1','PW2','PW3','PW4'))) and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and ((g.personal_did is not null and j.did=g.personal_did) or (g.event_id is not null and (exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=g.event_id and h.jamaah_did=j.did) or (g.official and ((k.scope_level='kelompok' and j.kelompok_nama=coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,''))) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4')))))))) into allowed_;
    if g.official and private.ubaid_gen2_live(g.kelompok_scope) and captured_ >= (select enabled_at from private.ubaid_gen2_pilot where scope=g.kelompok_scope) and (item->>'gen2' is distinct from '2' or not exists(select 1 from private.ubaid_face_template t where t.jamaah_did=did_ and t.gen2_encrypted is not null and t.gen2_at=t.approved_at and t.gen2_at<=captured_+interval '5 seconds')) then receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Perbarui biometrik wajah untuk meningkatkan akurasi'));continue;end if;
    if not allowed_ then receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Peserta tidak tersedia'));continue;end if;
    if g.official then
     -- Supervised terminal only. Never write to a closed event automatically.
     if g.event_id is null then raise exception 'Invalid official grant';end if;
     select * into k from public.ubnb_kegiatan where id=g.event_id for update;
     if k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false) then
      insert into private.ubaid_face_terminal_pilot_receipt(receipt_id,grant_id,event_key,event_id,jamaah_did,captured_at,official,result) values(rid,g.id,event_key_,g.event_id,did_,captured_,true,'review_required') on conflict do nothing;
      receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Acara ditutup; perlu pemeriksaan pengurus'));continue;
     end if;
     select status_hadir into prior_status_ from public.ubnb_kegiatan_hadir where kegiatan_id=g.event_id and jamaah_did=did_ for update;
     if not found then
      insert into public.ubnb_kegiatan_hadir(kegiatan_id,jamaah_did,jamaah_nama,jamaah_kk,status_hadir,input_by,input_via,catatan)
      select g.event_id,j.did,j.nama,j.nama_kk,'tidak_hadir','face-terminal','terminal_id','Ditambahkan saat identifikasi biometrik terminal.'
      from public.jamaah_desa j join private.ubaid_face_template t on t.jamaah_did=j.did
      where j.did=did_ and j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and (g.official and ((k.scope_level='kelompok' and j.kelompok_nama=coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,''))) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4'))))
      on conflict(kegiatan_id,jamaah_did) do nothing;
      get diagnostics accepted_=row_count;
      if accepted_>0 then update public.ubnb_kegiatan set peserta_wajib_count=(select count(*) from public.ubnb_kegiatan_hadir where kegiatan_id=g.event_id),updated_at=now() where id=g.event_id;end if;
      select status_hadir into prior_status_ from public.ubnb_kegiatan_hadir where kegiatan_id=g.event_id and jamaah_did=did_ for update;
      if not found then receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Peserta tidak tersedia'));continue;end if;
     end if;
     if prior_status_ in ('izin','sakit') then
      insert into private.ubaid_face_terminal_pilot_receipt(receipt_id,grant_id,event_key,event_id,jamaah_did,captured_at,official,result) values(rid,g.id,event_key_,g.event_id,did_,captured_,true,'review_required') on conflict do nothing;
      receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Status izin/sakit perlu pemeriksaan pengurus'));continue;
     end if;
     insert into private.ubaid_face_terminal_pilot_receipt(receipt_id,grant_id,event_key,event_id,jamaah_did,captured_at,official,result) values(rid,g.id,event_key_,g.event_id,did_,captured_,true,case when prior_status_='hadir' then 'duplicate' else 'accepted' end) on conflict do nothing;
     get diagnostics accepted_=row_count;
     if accepted_=1 and prior_status_<>'hadir' then
      update public.ubnb_kegiatan_hadir set status_hadir='hadir',hadir_at=captured_,input_by='face-terminal',input_via='terminal_id',updated_at=now() where kegiatan_id=g.event_id and jamaah_did=did_ and status_hadir='tidak_hadir';
      get diagnostics accepted_=row_count;if accepted_<>1 then raise exception 'Attendance state changed';end if;
      update private.ubaid_face_terminal_pilot_receipt set official_applied=true where receipt_id=rid;
      receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','accepted'));
     else
      receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','duplicate'));
     end if;
    else
     insert into private.ubaid_face_terminal_pilot_receipt(receipt_id,grant_id,event_key,event_id,jamaah_did,captured_at) values(rid,g.id,event_key_,g.event_id,did_,captured_) on conflict do nothing;
     get diagnostics accepted_=row_count;
     receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status',case when accepted_=1 then 'accepted' else 'duplicate' end));
    end if;
   exception when others then receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',item->>'id','status','rejected','reason','Data antrean tidak valid'));end;
  end loop;
  return jsonb_build_object('ok',true,'receipts',receipts_);
 end if;
 raise exception 'Tindakan tidak dikenal';
end$function$;

CREATE OR REPLACE FUNCTION public.ubaid_attendance_v2_delta(p_token text, p_known jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g private.ubaid_face_terminal_grant%rowtype; k public.ubnb_kegiatan%rowtype; key_ text; changed jsonb; versions jsonb;
begin
 if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_known) is distinct from 'object' or octet_length(p_known::text)>150000 then return jsonb_build_object('ok',false,'error','Permintaan tidak valid');end if;
 select * into g from private.ubaid_face_terminal_grant where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null and expires_at>now();
 if not found or not exists(select 1 from private.ubaid_attendance_v2_device d join private.ppg_online_entry e on e.token_hash=d.entry_hash and e.did=d.actor_did join private.ubnb_login_lock l on l.did=d.actor_did where d.grant_id=g.id and d.released_at is null and d.scope in ('Desa','PW1','PW2','PW3','PW4') and d.actor_did=g.v2_actor and d.event_id=g.event_id and g.kelompok_scope is not distinct from case when d.scope='Desa' then null else d.scope end and e.verified and e.expires_at>now() and e.lock_updated_at=l.updated_at and exists(select 1 from private.ubaid_attendance_v2_scopes(d.actor_did)s where s.scope=d.scope)) then return jsonb_build_object('ok',false,'error','Izin terminal tidak berlaku');end if;
 select * into k from public.ubnb_kegiatan where id=g.event_id and status='aktif' and tanggal=(now() at time zone 'Asia/Jakarta')::date and 'terminal'=any(mode) and scope_level=case when g.kelompok_scope is null then 'desa' else 'kelompok' end and scope_kelompok is not distinct from g.kelompok_scope;
 if not found then return jsonb_build_object('ok',false,'error','Acara tidak aktif');end if;
 if private.ubaid_gen2_live(g.kelompok_scope) and p_known->>'__gen2_protocol' is distinct from '2' then return jsonb_build_object('ok',false,'error','Perbarui aplikasi Terminal untuk menggunakan biometrik Gen2');end if;
 select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
 with eligible as (select j.did,j.nama,j.kelompok_nama kelompok,t.encrypted_template,case when private.ubaid_gen2_live(g.kelompok_scope) and t.gen2_at=t.approved_at then t.gen2_encrypted else null end gen2_encrypted,encode(extensions.digest(t.encrypted_template||coalesce(case when private.ubaid_gen2_live(g.kelompok_scope) and t.gen2_at=t.approved_at then t.gen2_encrypted end,''::bytea)||convert_to(j.nama||'|'||j.kelompok_nama,'UTF8'),'sha256'),'hex') rev from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where j.kelompok_nama in ('PW1','PW2','PW3','PW4') and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null order by j.did limit 1001)
 select coalesce(jsonb_object_agg(did,rev),'{}'),coalesce(jsonb_agg(jsonb_build_object('did',did,'nama',nama,'kelompok',kelompok,'template',encode(extensions.pgp_sym_decrypt_bytea(encrypted_template,key_),'base64'),'rev',rev,'gen2_template',case when gen2_encrypted is not null then encode(extensions.pgp_sym_decrypt_bytea(gen2_encrypted,key_),'base64') else null end)) filter (where p_known->>did is distinct from rev),'[]') into versions,changed from eligible;
 if (select count(*) from jsonb_object_keys(versions))>1000 then return jsonb_build_object('ok',false,'error','Kapasitas terminal terlampaui');end if;
 return jsonb_build_object('ok',true,'event_key','official:'||g.event_id,'event_name',k.acara_nama,'official',true,'gen2_required',private.ubaid_gen2_live(g.kelompok_scope),'expires_at',g.expires_at,'sync_until',g.sync_until,'server_time',now(),'versions',versions,'changed',changed);
end $function$;