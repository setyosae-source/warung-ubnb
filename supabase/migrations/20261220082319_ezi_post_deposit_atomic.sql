create unique index uq_ezi_deposit_provider_ref on public.jurnal_umum(referensi) where referensi like 'EZI-DGF-DEPOSIT:%';
create function public.fn_ezi_post_deposit(p_amount bigint,p_source_kas_id bigint,p_date date,p_provider_ref text,p_live_balance bigint,p_expected_book bigint,p_operator text,p_note text default '')
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_ref text; v_log bigint; v_j bigint; v_no text; v_ket text; v_book numeric; v_source numeric; v_src record; v_dst record; v_existing record;
begin
 if p_amount is null or p_amount<=0 or p_amount>1000000000 or p_live_balance is null or p_live_balance<0 or p_expected_book is null then raise exception 'Nominal/saldo tidak valid';end if;
 if p_date is null or p_date<date '2026-01-01' or p_date>(now() at time zone 'Asia/Jakarta')::date then raise exception 'Tanggal deposit tidak valid';end if;
 if p_provider_ref is null or trim(p_provider_ref)!~'^[A-Za-z0-9][A-Za-z0-9._:/-]{4,95}$' then raise exception 'Referensi deposit Digiflazz wajib valid (5-96 karakter)';end if;
 if p_operator is null or trim(p_operator)='' or length(p_operator)>120 or length(coalesce(p_note,''))>500 then raise exception 'Operator/catatan tidak valid';end if;
 v_ref:='EZI-DGF-DEPOSIT:'||lower(trim(p_provider_ref));
 perform pg_advisory_xact_lock(hashtext('ubnb-digiflazz-topup-reconciliation'));
 select id,no_jurnal into v_existing from public.jurnal_umum where referensi=v_ref;
 if found then raise exception 'Referensi deposit sudah dibukukan (%).',v_existing.no_jurnal;end if;
 if p_source_kas_id is null or p_source_kas_id not in (1,9,14,16,17,18,19,20) then raise exception 'Sumber kas tidak diizinkan';end if;
 perform 1 from public.kas where id in(13,p_source_kas_id) order by id for update;
 select k.id,k.nama,k.saldo,k.kode_coa,c.id as coa_id,c.nama as coa_nama into strict v_src from public.kas k join public.coa c on c.kode=k.kode_coa where k.id=p_source_kas_id;
 select k.id,k.nama,k.saldo,k.kode_coa,c.id as coa_id,c.nama as coa_nama into strict v_dst from public.kas k join public.coa c on c.kode=k.kode_coa where k.id=13 and k.kode_coa='1-108';
 v_book:=v_dst.saldo;v_source:=v_src.saldo;
 if v_book is null or v_book<>p_expected_book then raise exception 'Saldo pembukuan berubah; muat ulang sebelum posting';end if;
 if v_source is null or v_source<p_amount then raise exception 'Saldo kas sumber tidak cukup';end if;
 if p_live_balance-v_book<p_amount then raise exception 'Nominal melebihi selisih saldo positif';end if;
 if exists(select 1 from public.ppob_transaksi where supplier_id=1 and status in ('proses','pending') and coalesce(updated_at,created_at)>now()-interval '15 minutes') then raise exception 'Ada transaksi PPOB aktif; ulangi setelah selesai';end if;
 v_ket:='Deposit Digiflazz dari '||v_src.nama||'; ref '||trim(p_provider_ref)||'; saldo vendor saat verifikasi Rp'||p_live_balance||'; '||coalesce(p_note,'');
 insert into public.ppob_saldo_log(supplier_id,jenis,jumlah,catatan) values(1,'top_up',p_amount,v_ket) returning id into v_log;
 v_no:=public.fn_next_no_jurnal(extract(year from p_date)::int);
 insert into public.jurnal_umum(no_jurnal,tanggal,keterangan,referensi,total_debit,total_kredit,status,operator) values(v_no,p_date,v_ket,v_ref,p_amount,p_amount,'posted',p_operator) returning id into v_j;
 insert into public.jurnal_detail(jurnal_id,coa_id,kode_akun,nama_akun,debit,kredit,keterangan) values(v_j,v_dst.coa_id,v_dst.kode_coa,v_dst.coa_nama,p_amount,0,v_ket),(v_j,v_src.coa_id,v_src.kode_coa,v_src.coa_nama,0,p_amount,v_ket);
 insert into public.kas_mutasi(kas_id,tipe,jumlah,keterangan,operator,tanggal,kategori,ref_type,ref_id,ref_pair_id) values (p_source_kas_id,'keluar',p_amount,v_ket,p_operator,p_date,'transfer','ezi_deposit',v_log,v_ref),(13,'masuk',p_amount,v_ket,p_operator,p_date,'topup','ezi_deposit',v_log,v_ref);
 update public.kas set saldo=saldo+case when id=13 then p_amount else -p_amount end where id in(p_source_kas_id,13);
 update public.ppob_saldo_log set jurnal_id=v_j where id=v_log;
 return jsonb_build_object('ok',true,'log_id',v_log,'jurnal',v_no,'saldo_pembukuan',v_book+p_amount,'sisa_selisih',p_live_balance-v_book-p_amount);
end $$;
revoke all on function public.fn_ezi_post_deposit(bigint,bigint,date,text,bigint,bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.fn_ezi_post_deposit(bigint,bigint,date,text,bigint,bigint,text,text) to service_role;
comment on function public.fn_ezi_post_deposit(bigint,bigint,date,text,bigint,bigint,text,text) is 'Backend only: manually verified Digiflazz deposit. Requires fresh live balance, expected ledger balance, provider reference, confirmed source and date. No automatic posting.';