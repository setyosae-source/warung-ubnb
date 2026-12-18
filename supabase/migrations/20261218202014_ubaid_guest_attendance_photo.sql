-- Private, size-limited JPEG documents for guest attendance. No biometric descriptors.
create table if not exists private.dk_event_guest_photo (
 guest_id uuid primary key references private.dk_event_guest(id) on delete cascade,
 jpeg bytea not null check (octet_length(jpeg) between 100 and 120000),
 captured_at timestamptz not null default clock_timestamp()
);
alter table private.dk_event_guest_photo enable row level security;
revoke all on private.dk_event_guest_photo from public,anon,authenticated;

create or replace function public.dk_guest_checkin_photo(p_token text,p_name text,p_gender text,p_source text,p_request_id uuid,p_photo_base64 text,p_gps jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare photo_ bytea; reply_ jsonb; gid uuid; saved_ boolean:=false;
begin
 if p_photo_base64 is null or length(p_photo_base64) not between 136 and 160000 or p_photo_base64 !~ '^[A-Za-z0-9+/]+={0,2}$' then
   return jsonb_build_object('ok',false,'error','Ambil foto tamu yang valid terlebih dahulu.');
 end if;
 begin photo_:=decode(p_photo_base64,'base64'); exception when others then
  return jsonb_build_object('ok',false,'error','Format foto tidak valid.');
 end;
 if octet_length(photo_) not between 100 and 120000 or substring(photo_ from 1 for 3)<>decode('ffd8ff','hex') or substring(photo_ from octet_length(photo_)-1 for 2)<>decode('ffd9','hex') then
   return jsonb_build_object('ok',false,'error','Foto harus berformat JPEG dan ukuran maksimal 120 KB.');
 end if;
 reply_:=public.dk_guest_checkin(p_token,p_name,p_gender,p_source,p_request_id,p_gps);
 if reply_->>'ok' is distinct from 'true' then return reply_; end if;
 -- Only attach photo to the exact request, not an existing guest matched just by name.
 select g.id into gid from private.dk_event_guest g join public.ubnb_kegiatan k on k.id=g.kegiatan_id
 where k.public_token=nullif(btrim(p_token),'') and k.absen_public is true and g.request_id=p_request_id and g.status='hadir'
 and lower(regexp_replace(btrim(g.nama),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(p_name),'[[:space:]]+',' ','g')) and g.gender=p_gender;
 if found then
  insert into private.dk_event_guest_photo(guest_id,jpeg) values(gid,photo_) on conflict(guest_id) do nothing;
  saved_:=true;
 end if;
 return reply_||jsonb_build_object('photo_saved',saved_);
end $$;
revoke all on function public.dk_guest_checkin_photo(text,text,text,text,uuid,text,jsonb) from public;
grant execute on function public.dk_guest_checkin_photo(text,text,text,text,uuid,text,jsonb) to anon,authenticated;

create or replace function public.dk_guest_photo_get(p_operator_token text,p_guest_id uuid,p_kegiatan_id bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s record; p record;
begin
 select * into s from private.dk_attendance_session_row(p_operator_token);
 if not found then return jsonb_build_object('ok',false,'error','Sesi pengurus tidak valid.');end if;
 select f.jpeg,f.captured_at into p from private.dk_event_guest_photo f
 join private.dk_event_guest g on g.id=f.guest_id
 join public.ubnb_kegiatan k on k.id=g.kegiatan_id
 where g.id=p_guest_id and k.id=p_kegiatan_id
 and private.dk_calendar_can_view(s.role,s.kelompok_scope,k.scope_level,k.scope_kelompok);
 if not found then return jsonb_build_object('ok',false,'error','Foto tidak tersedia atau acara di luar akses Anda.');end if;
 return jsonb_build_object('ok',true,'photo_base64',replace(encode(p.jpeg,'base64'),chr(10),''),'captured_at',p.captured_at);
end $$;
revoke all on function public.dk_guest_photo_get(text,uuid,bigint) from public;
grant execute on function public.dk_guest_photo_get(text,uuid,bigint) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.dk_attendance_snapshot(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s record;
  v_masters jsonb;
  v_kegiatan jsonb;
  v_hadir jsonb;
  v_template_peserta jsonb;
  v_jadwal jsonb;
  v_exception jsonb;
begin
  select * into s from private.dk_attendance_session_row(p_token);
  if not found then
    return jsonb_build_object('ok',false,'error','Sesi absensi tidak valid atau sudah kedaluwarsa');
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by
    case x.scope_level when 'daerah' then 0 when 'desa' then 1 else 2 end,
    x.scope_kelompok nulls first,x.id),'[]'::jsonb)
  into v_masters
  from (
    select m.*
    from public.ubnb_acara_master m
    where m.aktif
      and private.dk_calendar_can_view(s.role,s.kelompok_scope,m.scope_level,m.scope_kelompok)
  ) x;

  select coalesce(jsonb_agg((to_jsonb(x)-'final_peserta') order by x.tanggal desc,x.id desc),'[]'::jsonb)
  into v_kegiatan
  from (
    select k.*
    from public.ubnb_kegiatan k
    where private.dk_calendar_can_view(s.role,s.kelompok_scope,k.scope_level,k.scope_kelompok)
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb)
  into v_hadir
  from (
    select h.*
    from public.ubnb_kegiatan_hadir h
    join public.ubnb_kegiatan k on k.id=h.kegiatan_id
    where private.dk_calendar_can_view(s.role,s.kelompok_scope,k.scope_level,k.scope_kelompok)
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.acara_id,x.jamaah_did),'[]'::jsonb)
  into v_template_peserta
  from (
    select tp.*
    from public.ubnb_acara_template_peserta tp
    join public.ubnb_acara_master m on m.id=tp.acara_id
    where m.aktif
      and private.dk_calendar_can_view(s.role,s.kelompok_scope,m.scope_level,m.scope_kelompok)
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb)
  into v_jadwal
  from (
    select j.*
    from private.ubnb_acara_jadwal j
    join public.ubnb_acara_master m on m.id=j.acara_id
    where j.aktif
      and private.dk_calendar_can_view(s.role,s.kelompok_scope,m.scope_level,m.scope_kelompok)
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.jadwal_id,x.tanggal_asli),'[]'::jsonb)
  into v_exception
  from (
    select e.*
    from private.ubnb_acara_exception e
    join private.ubnb_acara_jadwal j on j.id=e.jadwal_id
    join public.ubnb_acara_master m on m.id=j.acara_id
    where j.aktif
      and private.dk_calendar_can_view(s.role,s.kelompok_scope,m.scope_level,m.scope_kelompok)
  ) x;

  return jsonb_build_object(
    'ok',true,
    'masters',v_masters,
    'template_peserta',v_template_peserta,
    'kegiatan',v_kegiatan,
    'hadir',v_hadir,
    'guests',(select coalesce(jsonb_agg(jsonb_build_object('id','G:'||g.id,'kegiatan_id',g.kegiatan_id,'jamaah_nama',g.nama,'gender',g.gender,'status_hadir',g.status,'hadir_at',g.hadir_at,'input_via',g.input_via,'guest',true,'photo_available',exists(select 1 from private.dk_event_guest_photo f where f.guest_id=g.id))),'[]'::jsonb) from private.dk_event_guest g join public.ubnb_kegiatan k on k.id=g.kegiatan_id where private.dk_calendar_can_view(s.role,s.kelompok_scope,k.scope_level,k.scope_kelompok)),
    'jadwal',v_jadwal,
    'exceptions',v_exception
  );
end;
$function$
;
