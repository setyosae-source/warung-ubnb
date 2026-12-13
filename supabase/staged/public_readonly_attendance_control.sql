create or replace function public.dk_public_attendance_control(p_kegiatan_id bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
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
  select 'G:'||g.id::text,g.kegiatan_id,g.nama,g.gender,g.status,null::timestamptz,'manual'::text,true
  from private.dk_event_guest g where g.kegiatan_id=k.id
 ) r;
 return jsonb_build_object('ok',true,'read_only',true,'kegiatan',jsonb_build_array(jsonb_build_object(
  'id',k.id,'acara_nama',k.acara_nama,'tanggal',k.tanggal,'waktu',k.waktu,'waktu_selesai',k.waktu_selesai,
  'lokasi',k.lokasi,'scope_level',k.scope_level,'scope_kelompok',k.scope_kelompok,'status',k.status
 )),'hadir',rows_);
end
$function$;
revoke all on function public.dk_public_attendance_control(bigint) from public;
grant execute on function public.dk_public_attendance_control(bigint) to anon,authenticated;
comment on function public.dk_public_attendance_control(bigint) is 'Read-only attendance control for one publicly enabled event. No tokens, contact data, GPS, internal identities, notes, donations or write access are returned.';
