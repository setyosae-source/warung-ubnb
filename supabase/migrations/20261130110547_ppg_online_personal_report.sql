create or replace function public.ppg_online_personal_report(p_month text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_actor(); d1 date; d2 date; person public.jamaah_desa%rowtype;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Masuk PPG terlebih dahulu');end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok',false,'error','Bulan tidak valid');end if;
 begin d1:=(p_month||'-01')::date; exception when others then return jsonb_build_object('ok',false,'error','Bulan tidak valid');end;
 if d1>date_trunc('month',now() at time zone 'Asia/Jakarta')::date then return jsonb_build_object('ok',false,'error','Bulan belum berjalan');end if;
 d2:=least((d1+interval '1 month - 1 day')::date,(now() at time zone 'Asia/Jakarta')::date);
 select * into person from public.jamaah_desa where did=a;
 if not found then return jsonb_build_object('ok',false,'error','Akun tidak ditemukan');end if;
 return jsonb_build_object('ok',true,'did',a,'name',person.nama,'group',person.kelompok_nama,'start',d1,'end',d2,'events',private.raport_v2_parent(a,d1,d2));
end $$;
revoke all on function public.ppg_online_personal_report(text) from public,anon,authenticated;
grant execute on function public.ppg_online_personal_report(text) to anon,authenticated;
