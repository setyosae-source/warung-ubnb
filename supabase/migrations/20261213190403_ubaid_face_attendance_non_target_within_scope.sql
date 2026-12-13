CREATE OR REPLACE FUNCTION public.ubaid_face_event_entry_service(p_action text, p_token text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k public.ubnb_kegiatan%rowtype; m private.ubaid_portal_member%rowtype; s record; actor_ text; entry_verified_ boolean; did_ text; secret_ text; code_ text; key_ text; rows_ jsonb; n_ int; hash_ text; grant_id_ uuid; scope_ text; session_hash_ text; h public.ubnb_kegiatan_hadir%rowtype; j_ record;
begin
 if jsonb_typeof(p_data) is distinct from 'object' or length(coalesce(p_token,'')) not between 16 and 512 then return jsonb_build_object('ok',false,'error','Tautan tidak valid');end if;
 select ev.* into k from public.ubnb_kegiatan ev where ev.public_token=p_token and ev.status='aktif' and ev.tanggal=(now() at time zone 'Asia/Jakarta')::date and ev.absen_public;
 if not found then return jsonb_build_object('ok',true,'available',false);end if;
 scope_:=case when k.scope_level='kelompok' then coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,'')) else null end;
 if k.scope_level='kelompok' and scope_ is null then return jsonb_build_object('ok',true,'available',false);end if;
 if p_action='event_status' then return jsonb_build_object('ok',true,'available',true,'online','online'=any(k.mode),'scan_first','online'=any(k.mode),'terminal','terminal'=any(k.mode));end if;
 if p_action='event_register_match' then
  if not coalesce('online'=any(k.mode),false) then raise exception 'Absen online tidak tersedia';end if;
  select * into k from public.ubnb_kegiatan where id=k.id and public_token=p_token and status='aktif' and absen_public and tanggal=(now() at time zone 'Asia/Jakarta')::date and 'online'=any(mode) for update;
  if not found then raise exception 'Acara tidak aktif';end if;
  scope_:=case when k.scope_level='kelompok' then coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,'')) else null end;
  did_:=p_data->>'did';
  select j.did,j.nama,j.nama_kk,j.kelompok_nama into j_ from public.jamaah_desa j join private.ubaid_face_template t on t.jamaah_did=j.did where j.did=did_ and j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and ((k.scope_level='kelompok' and scope_ is not null and j.kelompok_nama=scope_) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4')));
  if not found then raise exception 'Peserta tidak tersedia dalam lingkup acara';end if;
  insert into public.ubnb_kegiatan_hadir(kegiatan_id,jamaah_did,jamaah_nama,jamaah_kk,status_hadir,input_by,input_via,catatan)
  values(k.id,j_.did,j_.nama,j_.nama_kk,'tidak_hadir','public-link','self','Ditambahkan saat identifikasi biometrik online.')
  on conflict(kegiatan_id,jamaah_did) do nothing;
  get diagnostics n_=row_count;
  if n_>0 then update public.ubnb_kegiatan set peserta_wajib_count=(select count(*) from public.ubnb_kegiatan_hadir where kegiatan_id=k.id),updated_at=now() where id=k.id;end if;
  select * into h from public.ubnb_kegiatan_hadir where kegiatan_id=k.id and jamaah_did=did_;
  return jsonb_build_object('ok',true,'person',jsonb_build_object('hadir_id',h.id,'nama',h.jamaah_nama,'kelompok',j_.kelompok_nama,'status_hadir',h.status_hadir));
 end if;
 if p_action='event_scan' then
  if not coalesce('online'=any(k.mode),false) then raise exception 'Absen online tidak tersedia';end if;
  hash_:=encode(extensions.digest('event-scan:'||p_token,'sha256'),'hex');
  insert into private.ubaid_face_terminal_test_rate(token_hash,last_attempt_at) values(hash_,now())
  on conflict(token_hash) do update set last_attempt_at=excluded.last_attempt_at where private.ubaid_face_terminal_test_rate.last_attempt_at<now()-interval '1 second';
  get diagnostics n_=row_count;if n_=0 then raise exception 'Tunggu sebentar sebelum mencoba lagi';end if;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]'::jsonb) into rows_ from (
    select j.did,h.id as hadir_id,j.nama,j.kelompok_nama as kelompok,coalesce(h.status_hadir,'tidak_hadir') as status_hadir,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template
      from public.jamaah_desa j join private.ubaid_face_template t on t.jamaah_did=j.did left join public.ubnb_kegiatan_hadir h on h.kegiatan_id=k.id and h.jamaah_did=j.did
     where j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and (scope_ is null or j.kelompok_nama=scope_) and (h.id is not null or ((k.scope_level='kelompok' and scope_ is not null and j.kelompok_nama=scope_) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4')))) order by j.did limit 1001
  ) x;
  if jsonb_array_length(rows_)>1000 then raise exception 'Kapasitas scan online terlampaui; gunakan nama atau kode';end if;
  return jsonb_build_object('ok',true,'available',true,'gallery',rows_);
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
  if g.expires_at<=now() then raise exception 'Izin pengenalan berakhir';end if;
  if g.event_id is not null and (k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false)) then raise exception 'Acara tidak aktif';end if;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]') into rows_ from (
   select j.did,j.nama,j.kelompok_nama as kelompok,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template
   from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did
   where j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and ((g.personal_did is not null and j.did=g.personal_did) or (g.event_id is not null and (exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=g.event_id and h.jamaah_did=j.did) or (g.official and ((k.scope_level='kelompok' and j.kelompok_nama=coalesce(nullif(k.scope_kelompok,''),nullif(k.kelompok,''))) or (k.scope_level='desa' and j.kelompok_nama in ('PW1','PW2','PW3','PW4'))))))) order by j.did limit 1000) x;
  return jsonb_build_object('ok',true,'event_key',event_key_,'event_name',event_name_,'official',g.official,'expires_at',g.expires_at,'sync_until',g.sync_until,'server_time',now(),'gallery',rows_);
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
 select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
 with eligible as (select j.did,j.nama,j.kelompok_nama kelompok,t.encrypted_template,encode(extensions.digest(t.encrypted_template||convert_to(j.nama||'|'||j.kelompok_nama,'UTF8'),'sha256'),'hex') rev from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where j.kelompok_nama in ('PW1','PW2','PW3','PW4') and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and j.status_sambung in ('Tetap','Sementara') and j.tgl_meninggal is null order by j.did limit 1001)
 select coalesce(jsonb_object_agg(did,rev),'{}'),coalesce(jsonb_agg(jsonb_build_object('did',did,'nama',nama,'kelompok',kelompok,'template',encode(extensions.pgp_sym_decrypt_bytea(encrypted_template,key_),'base64'),'rev',rev)) filter (where p_known->>did is distinct from rev),'[]') into versions,changed from eligible;
 if (select count(*) from jsonb_object_keys(versions))>1000 then return jsonb_build_object('ok',false,'error','Kapasitas terminal terlampaui');end if;
 return jsonb_build_object('ok',true,'event_key','official:'||g.event_id,'event_name',k.acara_nama,'official',true,'expires_at',g.expires_at,'sync_until',g.sync_until,'server_time',now(),'versions',versions,'changed',changed);
end $function$;