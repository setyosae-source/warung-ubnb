create function public.ubnb_assistant_purchase_history(p_from date, p_to date, p_before bigint default null)
returns table(id bigint, tanggal timestamptz, supplier text, total integer, status text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  actor jsonb := private.ubnb_secure_actor('staff');
begin
  if actor->>'id' is null then
    raise sqlstate 'PT401' using message = 'Sesi UBNB tidak berlaku.';
  end if;
  if actor->>'role' is distinct from 'pemilik' and not exists (
    select 1 from public.user_akses a
    where a.user_id = (actor->>'id')::bigint and a.menu = 'warung_riwayat_beli'
      and a.akses in ('lihat', 'edit')
  ) then
    raise sqlstate 'PT403' using message = 'Akun tidak memiliki akses Riwayat Beli.';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise sqlstate 'PT400' using message = 'Rentang tanggal tidak valid.';
  end if;

  return query
    select p.id, coalesce(p.tgl_beli,p.waktu), p.supplier_nama, p.total, p.status_bayar
    from public.pembelian p
    where coalesce(p.tgl_beli,p.waktu) >= (p_from::timestamp at time zone 'Asia/Jakarta')
      and coalesce(p.tgl_beli,p.waktu) < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta')
      and (p_before is null or p.id < p_before)
    order by p.id desc
    limit 100;
end;
$$;
revoke all on function public.ubnb_assistant_purchase_history(date,date,bigint) from public;
grant execute on function public.ubnb_assistant_purchase_history(date,date,bigint) to anon,authenticated;
