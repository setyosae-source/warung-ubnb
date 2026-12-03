create function public.ubnb_assistant_sales_history(p_from date, p_to date, p_customer text, p_latest boolean)
returns table(id bigint, tanggal timestamptz, pelanggan text, total integer, status text, barang jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  actor jsonb := private.ubnb_secure_actor('staff');
  customer text := nullif(trim(p_customer), '');
begin
  if actor->>'id' is null then
    raise sqlstate 'PT401' using message = 'Sesi UBNB tidak berlaku.';
  end if;
  if actor->>'role' is distinct from 'pemilik' and not exists (
    select 1 from public.user_akses a
    where a.user_id = (actor->>'id')::bigint and a.menu = 'warung_riwayat_jual'
      and a.akses in ('lihat', 'edit')
  ) then
    raise sqlstate 'PT403' using message = 'Akun tidak memiliki akses Riwayat Jual.';
  end if;
  if p_from > p_to or length(customer) > 160 then
    raise sqlstate 'PT400' using message = 'Filter penjualan tidak valid.';
  end if;
  return query
    select t.id, coalesce(t.tgl_transaksi,t.waktu), coalesce(nullif(t.nama_display,''),t.pelanggan),
      t.total, coalesce(nullif(t.status_bayar,''),'lunas'),
      (select jsonb_agg(jsonb_build_object('nama', i.value->>'nama', 'qty', i.value->>'qty') order by i.ord)
       from jsonb_array_elements(case when jsonb_typeof(t.items)='array' then t.items else '[]'::jsonb end)
         with ordinality i(value, ord) where i.ord <= 10)
    from public.transaksi t
    where (p_from is null or coalesce(t.tgl_transaksi,t.waktu) >= (p_from::timestamp at time zone 'Asia/Jakarta'))
      and (p_to is null or coalesce(t.tgl_transaksi,t.waktu) < ((p_to + 1)::timestamp at time zone 'Asia/Jakarta'))
      and (customer is null or strpos(lower(coalesce(t.pelanggan,'')),lower(customer)) > 0
        or strpos(lower(coalesce(t.nama_display,'')),lower(customer)) > 0)
    order by coalesce(t.tgl_transaksi,t.waktu) desc nulls last,t.id desc
    limit case when p_latest then 1 else 100 end;
end;
$$;
revoke all on function public.ubnb_assistant_sales_history(date,date,text,boolean) from public;
grant execute on function public.ubnb_assistant_sales_history(date,date,text,boolean) to anon,authenticated;
