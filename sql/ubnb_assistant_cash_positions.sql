create function public.ubnb_assistant_cash_positions(p_cash text default null)
returns table(nama text, modul text, saldo numeric)
language plpgsql stable security definer set search_path = ''
as $$
declare
  cash_name text := nullif(trim(p_cash),'');
begin
  if public.ubnb_secure_session('staff')->>'id' is null then
    raise sqlstate 'PT401' using message = 'Sesi UBNB tidak berlaku.';
  end if;
  if not public.ubnb_finance_recon_allowed() then
    raise sqlstate 'PT403' using message = 'Akun tidak memiliki akses data Keuangan.';
  end if;
  if length(cash_name) > 120 then
    raise sqlstate 'PT400' using message = 'Nama kas terlalu panjang.';
  end if;
  return query select k.nama,k.modul,k.saldo
    from public.kas k
    where coalesce(k.keterangan,'') not like '%TIDAK AKTIF%'
      and (cash_name is null or strpos(lower(k.nama),lower(cash_name)) > 0)
    order by k.nama,k.id;
end;
$$;
revoke all on function public.ubnb_assistant_cash_positions(text) from public;
grant execute on function public.ubnb_assistant_cash_positions(text) to anon,authenticated;
