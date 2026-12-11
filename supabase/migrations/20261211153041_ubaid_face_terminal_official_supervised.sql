-- Existing grants remain pilot; official activation is explicit.
alter table private.ubaid_face_terminal_grant add column official boolean not null default false;
alter table private.ubaid_face_terminal_grant add constraint ubaid_face_official_event_check check(not official or event_id is not null);
alter table private.ubaid_face_terminal_pilot_receipt add column official boolean not null default false;
alter table private.ubaid_face_terminal_pilot_receipt add column official_applied boolean not null default false;
alter table private.ubaid_face_terminal_pilot_receipt add column result text not null default 'accepted' check(result in ('accepted','duplicate','review_required'));
create or replace function public.ubaid_face_terminal_event_service(p_action text,p_token text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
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
 if g.operator_user_id is not null and not exists(select 1 from private.ubaid_portal_member pm where pm.user_id=g.operator_user_id and pm.enabled and pm.kelompok_scope is not distinct from g.kelompok_scope) then raise exception 'Akses pengurus dicabut';end if;
 if g.event_id is not null then
  select * into k from public.ubnb_kegiatan where id=g.event_id;
  if not found then raise exception 'Acara tidak tersedia';end if;
  event_key_:=case when g.official then 'official:' else 'event:' end||g.event_id;event_name_:=k.acara_nama;
 else event_key_:='pilot:'||g.id;event_name_:='Simulasi offline pribadi';end if;
 if p_action='snapshot' then
  if g.expires_at<=now() then raise exception 'Izin pengenalan berakhir';end if;
  if g.event_id is not null and (k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false)) then raise exception 'Acara tidak aktif';end if;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]') into rows_ from (
   select j.did,j.nama,j.kelompok_nama as kelompok,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template
   from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did
   where (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and ((g.personal_did is not null and j.did=g.personal_did) or (g.event_id is not null and exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=g.event_id and h.jamaah_did=j.did))) order by j.did limit 1000) x;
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
    select exists(select 1 from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where j.did=did_ and (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and ((g.personal_did is not null and j.did=g.personal_did) or (g.event_id is not null and exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=g.event_id and h.jamaah_did=j.did)))) into allowed_;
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
     if not found then receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status','rejected','reason','Peserta tidak tersedia'));continue;end if;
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
end$$;
revoke all on function public.ubaid_face_terminal_event_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ubaid_face_terminal_event_service(text,text,jsonb) to service_role;
