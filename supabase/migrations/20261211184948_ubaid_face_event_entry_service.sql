create table if not exists private.ubaid_face_event_rollout(event_id bigint primary key references public.ubnb_kegiatan(id),operator_user_id bigint not null references public.users(id),enabled boolean not null default true);
alter table private.ubaid_face_event_rollout enable row level security;
revoke all on private.ubaid_face_event_rollout from public,anon,authenticated;
create or replace function public.ubaid_face_event_entry_service(p_action text,p_token text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k public.ubnb_kegiatan%rowtype; m private.ubaid_portal_member%rowtype; s record; actor_ text; entry_verified_ boolean; did_ text; secret_ text; code_ text;
begin
 if jsonb_typeof(p_data) is distinct from 'object' or length(coalesce(p_token,'')) not between 16 and 512 then return jsonb_build_object('ok',false,'error','Tautan tidak valid');end if;
 select ev.* into k from public.ubnb_kegiatan ev join private.ubaid_face_event_rollout r on r.event_id=ev.id and r.enabled where ev.public_token=p_token and ev.status='aktif' and ev.tanggal=(now() at time zone 'Asia/Jakarta')::date and ev.absen_public;
 if not found then return jsonb_build_object('ok',true,'available',false);end if;
 select pm.* into m from private.ubaid_portal_member pm join private.ubaid_face_event_rollout r on r.operator_user_id=pm.user_id where r.event_id=k.id and r.enabled and pm.enabled;
 if not found then return jsonb_build_object('ok',true,'available',false);end if;
 if p_action='event_status' then return jsonb_build_object('ok',true,'available',true,'online','online'=any(k.mode),'terminal','terminal'=any(k.mode));end if;
 if p_action='event_terminal' then
  if not coalesce('terminal'=any(k.mode),false) or p_data->>'confirm' is distinct from 'supervised' then raise exception 'Terminal tidak aktif atau belum dikonfirmasi';end if;
  select * into s from private.dk_attendance_session_row(p_data->>'operator');
  if found and s.legacy_user_id is not distinct from m.user_id then
   return public.ubaid_face_terminal_event_service('issue_official',p_data->>'operator',jsonb_build_object('event_id',k.id::text,'confirm','supervised'));
  end if;
  if coalesce(p_data->>'selected','') !~ '^[a-f0-9]{64}$' or coalesce(p_data->>'entry','') !~ '^[a-f0-9]{64}$' then raise exception 'Buka terminal melalui Dashboard Kelompok dengan akun uji berwenang';end if;
  perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',p_data->>'selected','x-ubnb-ppg-entry',p_data->>'entry')::text,true);
  actor_:=private.ppg_online_actor();
  select exists(select 1 from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did where e.did=actor_ and e.token_hash=encode(extensions.digest(p_data->>'entry','sha256'),'hex') and e.verified and e.expires_at>now() and l.method is not null and l.updated_at=e.lock_updated_at) into entry_verified_;
  if not entry_verified_ or not exists(select 1 from private.ubaid_dashboard_face_rollout r where r.actor_did=actor_ and r.enabled) then raise exception 'Akun uji tidak berwenang';end if;
  secret_:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.ubaid_face_terminal_grant(token_hash,operator_user_id,kelompok_scope,event_id,official) values(encode(extensions.digest(secret_,'sha256'),'hex'),m.user_id,m.kelompok_scope,k.id,true);
  return jsonb_build_object('ok',true,'grant',secret_,'event',k.acara_nama,'expires_in',7200,'official',true);
 end if;
 if p_action not in ('event_invite','event_person_status') or not coalesce('online'=any(k.mode),false) then raise exception 'Absen online tidak tersedia';end if;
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
end $$;
revoke execute on function public.ubaid_face_event_entry_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ubaid_face_event_entry_service(text,text,jsonb) to service_role;