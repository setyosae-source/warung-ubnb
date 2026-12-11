-- Event-scoped terminal authorization and isolated pilot attendance receipt log.
create table private.ubaid_face_terminal_grant (
 id uuid primary key default gen_random_uuid(),
 token_hash text not null unique,
 operator_user_id bigint,
 kelompok_scope text,
 event_id bigint references public.ubnb_kegiatan(id) on delete cascade,
 personal_did text references private.ubaid_face_template(jamaah_did) on delete cascade,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '2 hours'),
 sync_until timestamptz not null default (now()+interval '24 hours'),
 revoked_at timestamptz,
 check ((event_id is not null and operator_user_id is not null and personal_did is null) or (event_id is null and operator_user_id is null and personal_did is not null))
);
create table private.ubaid_face_terminal_pilot_receipt (
 receipt_id uuid primary key,
 grant_id uuid not null references private.ubaid_face_terminal_grant(id) on delete cascade,
 event_key text not null,
 event_id bigint,
 jamaah_did text not null references public.jamaah_desa(did) on delete cascade,
 captured_at timestamptz not null,
 received_at timestamptz not null default now(),
 unique(event_key,jamaah_did)
);
alter table private.ubaid_face_terminal_grant enable row level security;
alter table private.ubaid_face_terminal_pilot_receipt enable row level security;
revoke all on private.ubaid_face_terminal_grant,private.ubaid_face_terminal_pilot_receipt from public,anon,authenticated,service_role;
create function public.ubaid_face_terminal_event_service(p_action text,p_token text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare s record; m private.ubaid_portal_member%rowtype; g private.ubaid_face_terminal_grant%rowtype; k public.ubnb_kegiatan%rowtype;
 event_ bigint; secret_ text; key_ text; event_key_ text; event_name_ text; rows_ jsonb; receipts_ jsonb:='[]'; item jsonb; rid uuid; did_ text; captured_ timestamptz; accepted_ int; allowed_ boolean;
begin
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Permintaan tidak valid';end if;
 if p_action in ('events','issue','receipts') then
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
   return jsonb_build_object('ok',true,'count',(select count(*) from private.ubaid_face_terminal_pilot_receipt r join public.jamaah_desa j on j.did=r.jamaah_did where r.event_id=event_ and (m.kelompok_scope is null or j.kelompok_nama=m.kelompok_scope)));
  end if;
  if k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false) then raise exception 'Terminal acara belum aktif';end if;
  secret_:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.ubaid_face_terminal_grant(token_hash,operator_user_id,kelompok_scope,event_id) values(encode(extensions.digest(secret_,'sha256'),'hex'),m.user_id,m.kelompok_scope,event_);
  return jsonb_build_object('ok',true,'grant',secret_,'event',k.acara_nama,'expires_in',7200);
 end if;
 if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Izin terminal tidak valid';end if;
 select * into g from private.ubaid_face_terminal_grant where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null;
 if not found then raise exception 'Izin terminal tidak berlaku';end if;
 if g.operator_user_id is not null and not exists(select 1 from private.ubaid_portal_member pm where pm.user_id=g.operator_user_id and pm.enabled and pm.kelompok_scope is not distinct from g.kelompok_scope) then raise exception 'Akses pengurus dicabut';end if;
 if g.event_id is not null then
  select * into k from public.ubnb_kegiatan where id=g.event_id;
  if not found then raise exception 'Acara tidak tersedia';end if;
  event_key_:='event:'||g.event_id;event_name_:=k.acara_nama;
 else event_key_:='pilot:'||g.id;event_name_:='Simulasi offline pribadi';end if;
 if p_action='snapshot' then
  if g.expires_at<=now() then raise exception 'Izin pengenalan berakhir';end if;
  if g.event_id is not null and (k.status<>'aktif' or k.tanggal<>(now() at time zone 'Asia/Jakarta')::date or not coalesce('terminal'=any(k.mode),false)) then raise exception 'Acara tidak aktif';end if;
  select decrypted_secret into strict key_ from vault.decrypted_secrets where name='ubaid_face_key_v1';
  select coalesce(jsonb_agg(x),'[]') into rows_ from (
   select j.did,j.nama,j.kelompok_nama as kelompok,encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,key_),'base64') as template
   from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did
   where (g.kelompok_scope is null or j.kelompok_nama=g.kelompok_scope) and ((g.personal_did is not null and j.did=g.personal_did) or (g.event_id is not null and exists(select 1 from public.ubnb_kegiatan_hadir h where h.kegiatan_id=g.event_id and h.jamaah_did=j.did))) order by j.did limit 1000) x;
  return jsonb_build_object('ok',true,'event_key',event_key_,'event_name',event_name_,'expires_at',g.expires_at,'sync_until',g.sync_until,'server_time',now(),'gallery',rows_);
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
    insert into private.ubaid_face_terminal_pilot_receipt(receipt_id,grant_id,event_key,event_id,jamaah_did,captured_at) values(rid,g.id,event_key_,g.event_id,did_,captured_) on conflict do nothing;
    get diagnostics accepted_=row_count;
    receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',rid,'status',case when accepted_=1 then 'accepted' else 'duplicate' end));
   exception when others then receipts_:=receipts_||jsonb_build_array(jsonb_build_object('id',item->>'id','status','rejected','reason','Data antrean tidak valid'));end;
  end loop;
  return jsonb_build_object('ok',true,'receipts',receipts_);
 end if;
 raise exception 'Tindakan tidak dikenal';
end$$;
revoke all on function public.ubaid_face_terminal_event_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ubaid_face_terminal_event_service(text,text,jsonb) to service_role;
