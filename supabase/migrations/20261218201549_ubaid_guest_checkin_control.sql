-- Guest check-in, uses the existing private guest ledger. No jamaah/master data changes.
alter table private.dk_event_guest add column if not exists hadir_at timestamptz;
alter table private.dk_event_guest add column if not exists input_via text not null default 'manual';
create or replace function private.dk_guest_attendance_timestamp() returns trigger language plpgsql set search_path='' as $$
begin
 if TG_OP='INSERT' then
   if new.status='hadir' then new.hadir_at:=coalesce(new.hadir_at,clock_timestamp()); end if;
 elsif new.status is distinct from old.status then
   new.hadir_at:=case when new.status='hadir' then clock_timestamp() else null end;
   new.input_via:='manual';
 end if;
 return new;
end $$;
drop trigger if exists dk_guest_attendance_timestamp on private.dk_event_guest;
create trigger dk_guest_attendance_timestamp before insert or update of status on private.dk_event_guest for each row execute function private.dk_guest_attendance_timestamp();
revoke all on function private.dk_guest_attendance_timestamp() from public,anon,authenticated;

create or replace function public.dk_guest_checkin(p_token text,p_name text,p_gender text,p_source text,p_request_id uuid,p_gps jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 k public.ubnb_kegiatan%rowtype;
 g private.dk_event_guest%rowtype;
 nm text:=btrim(regexp_replace(coalesce(p_name,''),'[[:space:]]+',' ','g'));
 already_ boolean:=false;
 total_ bigint; hadir_ bigint;
begin
 if length(nm) not between 2 and 150 or p_gender is null or p_gender not in ('L','P') or p_request_id is null or p_source is null or p_source not in ('terminal','online') then
  return jsonb_build_object('ok',false,'error','Isi nama lengkap dan jenis kelamin tamu.');
 end if;
 select * into k from public.ubnb_kegiatan where public_token=nullif(btrim(p_token),'') and absen_public is true limit 1 for update;
 if not found then return jsonb_build_object('ok',false,'error','Link acara tidak valid.');end if;
 if k.status is distinct from 'aktif' then return jsonb_build_object('ok',false,'error','Absen sudah ditutup.');end if;
 if p_source='terminal' and k.tanggal is distinct from (now() at time zone 'Asia/Jakarta')::date then
  return jsonb_build_object('ok',false,'error','Terminal hanya aktif pada tanggal acara.');end if;
 if p_source='online' then
  if not ('online'=any(coalesce(k.mode,array[]::text[]))) then return jsonb_build_object('ok',false,'error','Absen online tidak aktif.');end if;
  if jsonb_typeof(p_gps->'lat') is distinct from 'number' or jsonb_typeof(p_gps->'lng') is distinct from 'number' then
   return jsonb_build_object('ok',false,'error','Lokasi perangkat belum tersedia.');end if;
  if (p_gps->>'lat')::numeric not between -90 and 90 or (p_gps->>'lng')::numeric not between -180 and 180 then return jsonb_build_object('ok',false,'error','Lokasi perangkat tidak valid.');end if;
 end if;
 select * into g from private.dk_event_guest where kegiatan_id=k.id and (request_id=p_request_id or (lower(regexp_replace(btrim(nama),'[[:space:]]+',' ','g'))=lower(nm) and gender=p_gender)) order by (request_id=p_request_id) desc,id limit 1;
 if found then
  if g.status<>'hadir' then return jsonb_build_object('ok',false,'error','Tamu sudah terdaftar dengan status lain. Hubungi pengurus untuk koreksi.');end if;
  already_:=true;
 else
  insert into private.dk_event_guest(kegiatan_id,request_id,nama,gender,status,created_by,input_via)
  values(k.id,p_request_id,nm,p_gender,'hadir','guest-'||p_source,p_source) returning * into g;
  insert into private.dk_terminal_table_log(kegiatan_id,jamaah_did,actor,actor_name,field,before_value,after_value)
  values(k.id,'G:'||g.id,'guest-'||p_source,'Absen Tamu','add_guest','null',jsonb_build_object('nama',nm,'gender',p_gender,'status','hadir','input_via',p_source));
 end if;
 select count(*),count(*) filter(where status_hadir='hadir') into total_,hadir_ from public.ubnb_kegiatan_hadir where kegiatan_id=k.id;
 return jsonb_build_object('ok',true,'already',already_,'stats',jsonb_build_object('total',total_+(select count(*) from private.dk_event_guest where kegiatan_id=k.id),'hadir',hadir_+(select count(*) from private.dk_event_guest where kegiatan_id=k.id and status='hadir')));
end $$;
revoke all on function public.dk_guest_checkin(text,text,text,text,uuid,jsonb) from public;
grant execute on function public.dk_guest_checkin(text,text,text,text,uuid,jsonb) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.dk_public_attendance_control(p_kegiatan_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k public.ubnb_kegiatan%rowtype; rows_ jsonb;
begin
 if p_kegiatan_id is null or p_kegiatan_id<=0 then
  return jsonb_build_object('ok',false,'error','Tautan kontrol acara tidak lengkap.');
 end if;
 select * into k from public.ubnb_kegiatan e where e.id=p_kegiatan_id and e.absen_public is true;
 if not found then return jsonb_build_object('ok',false,'error','Kontrol acara tidak tersedia atau akses berbagi dinonaktifkan.');end if;
 select coalesce(jsonb_agg(to_jsonb(r) order by r.jamaah_nama),'[]'::jsonb) into rows_ from (
  select 'P:'||h.id::text as id,h.kegiatan_id,coalesce(j.nama,h.jamaah_nama,'') jamaah_nama,
   case when lower(coalesce(j.jenis_kelamin,'')) like 'l%' then 'L' when lower(coalesce(j.jenis_kelamin,'')) like 'p%' then 'P' else '' end gender,
   coalesce(h.status_hadir,'tidak_hadir') status_hadir,h.hadir_at,h.input_via,false guest
  from public.ubnb_kegiatan_hadir h left join public.jamaah_desa j on j.did=h.jamaah_did where h.kegiatan_id=k.id
  union all
  select 'G:'||g.id::text,g.kegiatan_id,g.nama,g.gender,g.status,g.hadir_at,g.input_via,true
  from private.dk_event_guest g where g.kegiatan_id=k.id
 ) r;
 return jsonb_build_object('ok',true,'read_only',true,'kegiatan',jsonb_build_array(jsonb_build_object(
  'id',k.id,'acara_nama',k.acara_nama,'tanggal',k.tanggal,'waktu',k.waktu,'waktu_selesai',k.waktu_selesai,
  'lokasi',k.lokasi,'scope_level',k.scope_level,'scope_kelompok',k.scope_kelompok,'status',k.status
 )),'hadir',rows_);
end
$function$
;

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
    'guests',(select coalesce(jsonb_agg(jsonb_build_object('id','G:'||g.id,'kegiatan_id',g.kegiatan_id,'jamaah_nama',g.nama,'gender',g.gender,'status_hadir',g.status,'hadir_at',g.hadir_at,'input_via',g.input_via,'guest',true)),'[]'::jsonb) from private.dk_event_guest g join public.ubnb_kegiatan k on k.id=g.kegiatan_id where private.dk_calendar_can_view(s.role,s.kelompok_scope,k.scope_level,k.scope_kelompok)),
    'jadwal',v_jadwal,
    'exceptions',v_exception
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.dk_public_attendance_get(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  k public.ubnb_kegiatan%rowtype;
  v_daftar jsonb := '[]'::jsonb;
begin
  select *
    into k
  from public.ubnb_kegiatan
  where public_token = nullif(trim(p_token),'')
    and absen_public is true
  limit 1;

  if not found then
    return jsonb_build_object('ok',false,'error','Kegiatan tidak ditemukan / link kadaluarsa');
  end if;

  if k.status = 'aktif' and 'online' = any(coalesce(k.mode,array[]::text[])) then
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id',h.id,
        'jamaah_did',h.jamaah_did,
        'jamaah_nama',h.jamaah_nama,
        'jamaah_kk',h.jamaah_kk,
        'status_hadir',h.status_hadir
      ) order by h.jamaah_nama
    ), '[]'::jsonb)
    into v_daftar
    from public.ubnb_kegiatan_hadir h
    where h.kegiatan_id = k.id;
  end if;

  return jsonb_build_object(
    'ok',true,
    'kegiatan',jsonb_build_object(
      'id',k.id,
      'acara_nama',k.acara_nama,
      'kelompok',k.kelompok,
      'tanggal',k.tanggal,
      'waktu',k.waktu,
      'waktu_selesai',k.waktu_selesai,
      'lokasi',k.lokasi,
      'mode',k.mode,
      'status',k.status,
      'absen_public',k.absen_public,
      'public_token',k.public_token
    ),
    'daftar',v_daftar,
    'guest_stats',jsonb_build_object('total',(select count(*) from private.dk_event_guest where kegiatan_id=k.id),'hadir',(select count(*) from private.dk_event_guest where kegiatan_id=k.id and status='hadir'))
  );
end;
$function$
;
