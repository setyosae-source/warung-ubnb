create view public.v_ezi_digiflazz_reconciliation with (security_invoker=true) as
select s.id as supplier_id, k.id as kas_id, k.saldo as saldo_pembukuan,
 t.id as transaksi_snapshot_id, t.snapshot_at, t.saldo as saldo_vendor_terakhir,
 t.saldo-k.saldo as selisih,
 case when t.id is null then 'snapshot_tidak_tersedia'
 when k.id is null then 'kas_tidak_tersedia'
 when t.saldo=k.saldo then 'cocok_snapshot'
 else 'perlu_rekonsiliasi' end as status_rekonsiliasi,
 l.id as topup_tercatat_terakhir_id, l.created_at as topup_tercatat_terakhir_at,
 l.jumlah as topup_tercatat_terakhir_nominal,
 now()-t.snapshot_at as usia_snapshot
from public.ppob_supplier s
left join public.kas k on k.kode_coa='1-108' and k.nama='Kas Digiflazz'
left join lateral (
 select p.id,coalesce(p.completed_at,p.executed_at,p.created_at) as snapshot_at,
 coalesce(p.raw_response->>'buyer_last_saldo',p.raw_response->'payment'->>'buyer_last_saldo')::numeric as saldo
 from public.ppob_transaksi p
 where p.supplier_id=s.id and p.status='sukses'
 and coalesce(p.raw_response->>'buyer_last_saldo',p.raw_response->'payment'->>'buyer_last_saldo') ~ '^[0-9]+(\.[0-9]+)?$'
 order by coalesce(p.completed_at,p.executed_at,p.created_at) desc,p.id desc limit 1
) t on true
left join lateral (
 select sl.id,sl.created_at,sl.jumlah from public.ppob_saldo_log sl
 join public.jurnal_umum j on j.id=sl.jurnal_id and j.status='posted'
 where sl.supplier_id=s.id and sl.jenis='top_up'
 order by sl.created_at desc,sl.id desc limit 1
) l on true
where s.nama='Digiflazz (Production)';
comment on view public.v_ezi_digiflazz_reconciliation is 'Server-side read-only reconciliation; compares last recorded successful vendor balance snapshot to current book balance. Difference is not proof of deposit. Confirm live balance and actual funds source before posting. Never auto-post.';
revoke all on public.v_ezi_digiflazz_reconciliation from public,anon,authenticated,service_role;
grant select on public.v_ezi_digiflazz_reconciliation to service_role;