CREATE OR REPLACE FUNCTION public.dk_public_attendance_log(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k public.ubnb_kegiatan%rowtype; records_ jsonb; hadir_ bigint; izin_ bigint; tamu_ bigint;
begin
 select * into k from public.ubnb_kegiatan where public_token=nullif(btrim(p_token),'') and absen_public=true limit 1;
 if not found or not ('online'=any(coalesce(k.mode,array[]::text[]))) then return jsonb_build_object('ok',false,'error','Catatan kehadiran tidak tersedia.');end if;
 with records as (
  select coalesce(h.jamaah_nama,'') nama,h.status_hadir status,case when h.status_hadir='hadir' then h.hadir_at else h.updated_at end recorded_at,false guest,case when lower(btrim(coalesce(j.jenis_kelamin,''))) in ('l','laki-laki') then 'L' when lower(btrim(coalesce(j.jenis_kelamin,''))) in ('p','perempuan') then 'P' else '' end gender
  from public.ubnb_kegiatan_hadir h left join public.jamaah_desa j on j.did=h.jamaah_did where h.kegiatan_id=k.id and h.status_hadir in ('hadir','izin')
  union all
  select g.nama,g.status,case when g.status='hadir' then g.hadir_at else g.updated_at end,true,g.gender
  from private.dk_event_guest g where g.kegiatan_id=k.id and g.status in ('hadir','izin')
 )
 select coalesce(jsonb_agg(to_jsonb(r) order by r.recorded_at desc nulls last,r.nama),'[]'::jsonb),
 count(*) filter(where r.status='hadir'),count(*) filter(where r.status='izin'),count(*) filter(where r.guest and r.status='hadir')
 into records_,hadir_,izin_,tamu_ from records r;
 return jsonb_build_object('ok',true,'data',records_,'counts',jsonb_build_object('hadir',hadir_,'izin',izin_,'tamu_hadir',tamu_));
end $function$
;
comment on function public.dk_public_attendance_log(text) is 'Event-token scoped read-only Hadir/Izin list with gender groups, no notes, GPS, photo or internal identity.';
