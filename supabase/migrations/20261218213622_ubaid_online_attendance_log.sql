-- Online public attendance log: only recorded Hadir and Izin, never private details.
create or replace function public.dk_public_attendance_log(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare k public.ubnb_kegiatan%rowtype; records_ jsonb; hadir_ bigint; izin_ bigint; tamu_ bigint;
begin
 select * into k from public.ubnb_kegiatan where public_token=nullif(btrim(p_token),'') and absen_public=true limit 1;
 if not found or not ('online'=any(coalesce(k.mode,array[]::text[]))) then return jsonb_build_object('ok',false,'error','Catatan kehadiran tidak tersedia.');end if;
 with records as (
  select coalesce(h.jamaah_nama,'') nama,h.status_hadir status,case when h.status_hadir='hadir' then h.hadir_at else h.updated_at end recorded_at,false guest
  from public.ubnb_kegiatan_hadir h where h.kegiatan_id=k.id and h.status_hadir in ('hadir','izin')
  union all
  select g.nama,g.status,case when g.status='hadir' then g.hadir_at else g.updated_at end,true
  from private.dk_event_guest g where g.kegiatan_id=k.id and g.status in ('hadir','izin')
 )
 select coalesce(jsonb_agg(to_jsonb(r) order by r.recorded_at desc nulls last,r.nama),'[]'::jsonb),
 count(*) filter(where r.status='hadir'),count(*) filter(where r.status='izin'),count(*) filter(where r.guest and r.status='hadir')
 into records_,hadir_,izin_,tamu_ from records r;
 return jsonb_build_object('ok',true,'data',records_,'counts',jsonb_build_object('hadir',hadir_,'izin',izin_,'tamu_hadir',tamu_));
end $$;
revoke all on function public.dk_public_attendance_log(text) from public;
grant execute on function public.dk_public_attendance_log(text) to anon,authenticated;
comment on function public.dk_public_attendance_log(text) is 'Read-only event-token attendance log. Hadir/Izin only; name, status, recorded time, guest marker. No GPS, notes, photo or internal identity.';
