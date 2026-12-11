alter table private.ubaid_face_online_test add column if not exists official boolean not null default false;
create table if not exists private.ubaid_face_online_official_receipt(token_hash text primary key,event_id bigint not null references public.ubnb_kegiatan(id) on delete cascade,jamaah_did text not null references public.jamaah_desa(did),received_at timestamptz not null default now(),official_result text not null check (official_result in ('accepted','already','review_status','review_closed')));
alter table private.ubaid_face_online_official_receipt enable row level security;
revoke all on private.ubaid_face_online_official_receipt from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.ubaid_face_match_pilot_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record; m private.ubaid_portal_member%rowtype; inv private.ubaid_face_online_test%rowtype;
 ev public.ubnb_kegiatan%rowtype; event_id bigint; did_ text; secret_ text; key_ text; hash_ text; rows_ jsonb; n int; last_ timestamptz; nonce_ uuid; event_name_ text; had_ public.ubnb_kegiatan_hadir%rowtype; result_ text; gps_ jsonb;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Permintaan tidak valid';end if;
 if p_action in ('online_open','online_match','online_record') then
  if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Tautan uji tidak valid';end if;
  select * into inv from private.ubaid_face_online_test where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') for update;
  if not found or inv.expires_at<=now() or (p_action<>'online_record' and inv.attempts>=10) then raise exception 'Tautan uji sudah habis atau tidak berlaku';end if;
  if inv.event_id is not null then
   select * into ev from public.ubnb_kegiatan k where k.id=inv.event_id and k.status='aktif' and 'online'=any(k.mode) and k.absen_public and k.tanggal=(now() at time zone 'Asia/Jakarta')::date for update;
   if (not found and not (inv.official and p_action='online_record')) or not exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=inv.event_id and h.jamaah_did=inv.jamaah_did) then raise exception 'Acara online atau peserta tidak tersedia';end if;
   if not exists(select 1 from private.ubaid_portal_member pm where pm.user_id=inv.operator_user_id and pm.enabled and pm.kelompok_scope is not distinct from inv.kelompok_scope) then raise exception 'Izin pengurus dicabut';end if;
   if inv.official and inv.kelompok_scope is not null and not exists(select 1 from public.jamaah_desa j where j.did=inv.jamaah_did and j.kelompok_nama=inv.kelompok_scope) then raise exception 'Peserta di luar lingkup izin';end if;
   event_name_:=ev.acara_nama;
  elsif inv.gps_required then event_name_:='Simulasi absen online';end if;
  if p_action='online_record' then
   if inv.last_attempt_nonce is null or inv.last_attempt_nonce::text is distinct from p_data->>'nonce' or inv.last_attempt_at<now()-interval '1 minute' then raise exception 'Sesi verifikasi tidak berlaku';end if;
   if inv.gps_required and p_data->>'gps_ok' is distinct from 'yes' then raise exception 'Lokasi belum tersedia';end if;
   if inv.official then
    if inv.event_id is null then raise exception 'Acara resmi diperlukan';end if;
    gps_:=p_data->'gps';
    if jsonb_typeof(gps_) is distinct from 'object' or jsonb_typeof(gps_->'lat') is distinct from 'number' or jsonb_typeof(gps_->'lng') is distinct from 'number' or jsonb_typeof(gps_->'accuracy') is distinct from 'number' then raise exception 'Lokasi tidak valid';end if;
    if abs((gps_->>'lat')::numeric)>90 or abs((gps_->>'lng')::numeric)>180 or (gps_->>'accuracy')::numeric<0 then raise exception 'Lokasi tidak valid';end if;
    select r.official_result into result_ from private.ubaid_face_online_official_receipt r where r.token_hash=inv.token_hash;
    if found then
     update private.ubaid_face_online_test set last_attempt_nonce=null where token_hash=inv.token_hash;
     return jsonb_build_object('ok',true,'receipt','duplicate','official_result',result_);
    end if;
    select * into had_ from public.ubnb_kegiatan_hadir a where a.kegiatan_id=inv.event_id and a.jamaah_did=inv.jamaah_did for update;
    if not found then raise exception 'Peserta tidak tersedia';end if;
    if ev.id is null then result_:='review_closed';
    elsif had_.status_hadir='hadir' then result_:='already';
    elsif had_.status_hadir in ('izin','sakit') then result_:='review_status';
    elsif had_.status_hadir='tidak_hadir' then
     update public.ubnb_kegiatan_hadir set status_hadir='hadir',hadir_at=now(),catatan=null,input_via='self',input_by='face-online',lokasi_gps=jsonb_build_object('lat',gps_->'lat','lng',gps_->'lng','accuracy',gps_->'accuracy'),updated_at=now() where id=had_.id;
     result_:='accepted';
    else result_:='review_status';end if;
    insert into private.ubaid_face_online_official_receipt(token_hash,event_id,jamaah_did,official_result) values(inv.token_hash,inv.event_id,inv.jamaah_did,result_);
    update private.ubaid_face_online_test set last_attempt_nonce=null where token_hash=inv.token_hash;
    return jsonb_build_object('ok',true,'receipt','accepted','official_result',result_);
   end if;
   insert into private.ubaid_face_online_pilot_receipt(token_hash,event_id,jamaah_did,gps_available) values(inv.token_hash,inv.event_id,inv.jamaah_did,p_data->>'gps_ok'='yes') on conflict do nothing;
   get diagnostics n=row_count;
   update private.ubaid_face_online_test set last_attempt_nonce=null where token_hash=inv.token_hash;
   return jsonb_build_object('ok',true,'receipt',case when n=1 then 'accepted' else 'duplicate' end);
  end if;
  if p_action='online_open' then
   return (select jsonb_build_object('ok',true,'nama',nama,'kelompok',kelompok_nama,'remaining',10-inv.attempts,'event_name',event_name_,'gps_required',inv.gps_required,'official',inv.official) from public.jamaah_desa where did=inv.jamaah_did);
  end if;
  if inv.last_attempt_at is not null and inv.last_attempt_at>now()-interval '2 seconds' then raise exception 'Tunggu sebelum mencoba kembali';end if;
  if inv.gps_required and p_data->>'gps_ok' is distinct from 'yes' then raise exception 'Lokasi perangkat diperlukan';end if;
  nonce_:=gen_random_uuid();
  update private.ubaid_face_online_test set attempts=attempts+1,last_attempt_at=now(),last_attempt_nonce=nonce_ where token_hash=inv.token_hash;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  return jsonb_build_object('ok',true,'remaining',9-inv.attempts,'record_required',inv.gps_required or inv.event_id is not null,'official',inv.official,'nonce',nonce_,'gallery',(select jsonb_build_array(jsonb_build_object('did',j.did,'nama',j.nama,'kelompok',j.kelompok_nama,'template',encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64'))) from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where t.jamaah_did=inv.jamaah_did));
 end if;
 select * into s from private.dk_attendance_session_row(p_token);
 if not found then raise exception 'Silakan login Portal UBAID';end if;
 select * into m from private.ubaid_portal_member where user_id=s.legacy_user_id and enabled;
 if not found then raise exception 'Akses pengurus diperlukan';end if;
 if p_action in ('events','online_events') then
  return jsonb_build_object('ok',true,'events',(select coalesce(jsonb_agg(x),'[]') from (
    select k.id,k.acara_nama,k.tanggal,k.scope_level,k.scope_kelompok
    from public.ubnb_kegiatan k where k.tanggal=(now() at time zone 'Asia/Jakarta')::date and k.status='aktif' and (p_action='events' or ('online'=any(k.mode) and k.absen_public))
    and (m.kelompok_scope is null or k.scope_level in ('desa','daerah') or coalesce(k.scope_kelompok,k.kelompok)=m.kelompok_scope)
    order by k.id limit 50) x),
    'enrolled',(select count(*) from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)));
 elsif p_action in ('online_invite','online_invite_official') then
  if p_action='online_invite_official' and (coalesce(p_data->>'event_id','')='' or p_data->>'confirm' is distinct from 'official') then raise exception 'Pilih acara dan konfirmasi absensi resmi';end if;
  select t.jamaah_did into did_ from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where t.jamaah_did=p_data->>'did' and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope);
  if did_ is null then raise exception 'Jamaah belum memiliki template atau di luar lingkup Anda';end if;
  if coalesce(p_data->>'event_id','')<>'' then
   if p_data->>'event_id' !~ '^[0-9]{1,18}$' then raise exception 'Acara tidak valid';end if;
   event_id:=(p_data->>'event_id')::bigint;
   select * into ev from public.ubnb_kegiatan k where k.id=event_id and k.status='aktif' and k.tanggal=(now() at time zone 'Asia/Jakarta')::date and 'online'=any(k.mode) and k.absen_public and (m.kelompok_scope is null or k.scope_level in ('desa','daerah') or coalesce(k.scope_kelompok,k.kelompok)=m.kelompok_scope);
   if not found or not exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=event_id and h.jamaah_did=did_) then raise exception 'Jamaah bukan peserta acara online aktif';end if;
  end if;
  delete from private.ubaid_face_online_test where expires_at<now();
  secret_:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.ubaid_face_online_test(token_hash,jamaah_did,created_by,event_id,operator_user_id,kelompok_scope,gps_required,official) values(encode(extensions.digest(secret_,'sha256'),'hex'),did_,s.username,event_id,case when event_id is not null then m.user_id else null end,m.kelompok_scope,event_id is not null,p_action='online_invite_official');
  return jsonb_build_object('ok',true,'test_token',secret_,'official',p_action='online_invite_official');
 elsif p_action='terminal_match' then
  if coalesce(p_data->>'event_id','')<>'' then
   if p_data->>'event_id' !~ '^[0-9]{1,18}$' then raise exception 'Acara tidak valid';end if;
   event_id:=(p_data->>'event_id')::bigint;
   select * into ev from public.ubnb_kegiatan k where k.id=event_id and k.tanggal=(now() at time zone 'Asia/Jakarta')::date and k.status='aktif' and (m.kelompok_scope is null or k.scope_level in ('desa','daerah') or coalesce(k.scope_kelompok,k.kelompok)=m.kelompok_scope);
   if not found then raise exception 'Acara tidak aktif atau tidak diizinkan';end if;
  end if;
  hash_:=encode(extensions.digest(p_token,'sha256'),'hex');
  insert into private.ubaid_face_terminal_test_rate(token_hash,last_attempt_at) values(hash_,now())
  on conflict(token_hash) do update set last_attempt_at=excluded.last_attempt_at where private.ubaid_face_terminal_test_rate.last_attempt_at<now()-interval '1 second';
  get diagnostics n=row_count;if n=0 then raise exception 'Tunggu sebelum mencoba kembali';end if;
  delete from private.ubaid_face_terminal_test_rate where last_attempt_at<now()-interval '24 hours';
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]') into rows_ from (
    select j.did,j.nama,j.kelompok_nama as kelompok,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template
    from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did
    where (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)
    and (event_id is null or exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=event_id and h.jamaah_did=j.did))
    order by j.did limit 1000
  ) x;
  return jsonb_build_object('ok',true,'gallery',rows_);
 end if;
 raise exception 'Tindakan tidak dikenal';
end$function$
;
revoke execute on function public.ubaid_face_match_pilot_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ubaid_face_match_pilot_service(text,text,jsonb) to service_role;
