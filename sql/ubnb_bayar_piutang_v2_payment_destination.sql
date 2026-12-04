CREATE OR REPLACE FUNCTION public.ubnb_bayar_piutang_v2(p_id bigint, p_tanggal date, p_jumlah numeric, p_token uuid, p_metode text, p_kas bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 actor text:=nullif(public.ubnb_secure_session('staff')->>'username','');
 h public.hutang%rowtype;
 source_id bigint; source_type text; prefix text; ref text; amount numeric; jid bigint;
 paid timestamptz; cash_code text; payment_label text;
begin
 if actor is null then raise exception 'Sesi petugas diperlukan'; end if;
 if not coalesce((p_metode='tunai' and p_kas in (1,9,14,19,20)) or (p_metode='transfer' and p_kas in (16,17,18)),false) then
   raise exception 'Pilih kas atau rekening sesuai metode pembayaran';
 end if;
 payment_label:='Pembayaran piutang #'||p_id||' ('||p_metode||')';
 if p_token is null or p_tanggal is null or p_tanggal<date '2026-01-01' or p_tanggal>(now() at time zone 'Asia/Jakarta')::date then
   raise exception 'Tanggal uang diterima wajib diisi dan harus dalam periode berjalan';
 end if;
 select ref_type,ref_id into strict source_type,source_id from public.hutang where id=p_id and tipe='piutang';
 if source_type='transaksi' then perform 1 from public.transaksi where id=source_id for update;
 elsif source_type='ppob' then perform 1 from public.ppob where id=source_id for update;
 end if;
 select * into strict h from public.hutang where id=p_id and tipe='piutang' for update;
 if h.ref_type is distinct from source_type or h.ref_id is distinct from source_id then raise exception 'Tagihan berubah'; end if;
 prefix:=case source_type when 'transaksi' then 'AR-TRX-'||source_id when 'ppob' then 'AR-PPOB-'||source_id else 'AR-MANUAL-'||p_id end;
 ref:=prefix||'-'||p_token;
 if exists(select 1 from public.jurnal_umum where referensi=ref and status='posted') then return false; end if;
 if h.lunas then raise exception 'Tagihan sudah lunas'; end if;
 if p_tanggal < (h.tgl at time zone 'Asia/Jakarta')::date then raise exception 'Tanggal uang diterima sebelum tanggal tagihan'; end if;
 amount:=coalesce(p_jumlah,h.jml);
 if amount is null or amount<=0 or amount>h.jml or amount<>trunc(amount) then raise exception 'Jumlah pembayaran melebihi sisa piutang atau tidak valid'; end if;
 select kode_coa into cash_code from public.kas where id=p_kas and coalesce(keterangan,'') not like '%TIDAK AKTIF%' and saldo is not null for update;
 if cash_code is null or cash_code='1-113' then raise exception 'Kas penerima tidak tersedia'; end if;
 paid:=p_tanggal::timestamp at time zone 'Asia/Jakarta';
 insert into public.jurnal_umum(no_jurnal,tanggal,keterangan,referensi,total_debit,total_kredit,status,operator)
 values(public.fn_next_no_jurnal(extract(year from p_tanggal)::int),p_tanggal,payment_label,ref,amount,amount,'posted',actor) returning id into jid;
 insert into public.jurnal_detail(jurnal_id,coa_id,kode_akun,nama_akun,debit,kredit)
 select jid,id,kode,nama,case when kode=cash_code then amount else 0 end,case when kode='1-113' then amount else 0 end from public.coa where kode in (cash_code,'1-113');
 if (select count(*) from public.jurnal_detail where jurnal_id=jid)<>2 then raise exception 'Akun kas dan piutang tidak lengkap'; end if;
 insert into public.kas_mutasi(kas_id,tipe,jumlah,keterangan,operator,tanggal,kategori,ref_type,ref_id,ref_pair_id,toko_id)
 values(p_kas,'masuk',amount,payment_label,actor,p_tanggal,'pelunasan','piutang_bayar',p_id,ref,h.toko_id);
 if amount=h.jml then
   update public.hutang set lunas=true,lunas_at=paid,lunas_oleh=actor,kas_pelunasan_id=p_kas where id=p_id;
   if source_type='transaksi' then update public.transaksi set status_bayar='lunas' where id=source_id;
   elsif source_type='ppob' then update public.ppob set status_bayar='lunas' where id=source_id; end if;
   if not exists(select 1 from public.hutang where id=p_id and lunas) then raise exception 'Pencatatan pelunasan gagal'; end if;
 else
   update public.hutang set jml=h.jml-amount where id=p_id;
 end if;
 if p_kas=1 then perform public.ubnb_recalc_kas_bmt_2026();
 else update public.kas set saldo=saldo+amount where id=p_kas; end if;
 return true;
end;
$function$;

revoke all on function public.ubnb_bayar_piutang_v2(bigint,date,numeric,uuid,text,bigint) from public;
grant execute on function public.ubnb_bayar_piutang_v2(bigint,date,numeric,uuid,text,bigint) to anon,authenticated;
