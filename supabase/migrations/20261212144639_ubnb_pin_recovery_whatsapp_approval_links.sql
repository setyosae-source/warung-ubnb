alter table private.ubnb_pin_recovery_request add column if not exists request_ref text not null default encode(extensions.gen_random_bytes(16),'hex');
alter table private.ubnb_pin_recovery_request add constraint ubnb_pin_recovery_request_ref_unique unique(request_ref);
create or replace function public.ubnb_pin_recovery(p_action text, p_did text default null, p_code text default null, p_pin text default null, p_confirm text default null)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare a text:=private.ppg_online_selected_actor(); v text:=private.ppg_online_actor(); is_admin boolean:=false;
 r private.ubnb_pin_recovery_request%rowtype; l private.ubnb_login_lock%rowtype; code_ text; hash_ text; target_ text; hdr jsonb; wa_ text; ref_ text;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Sesi berakhir. Pilih nama kembali.'); end if;
 hdr:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 select exists(select 1 from private.ubnb_pin_recovery_admin o join private.ubnb_login_lock k on k.did=o.did join private.ppg_online_entry e on e.did=o.did where o.did=a and v=a and k.method='pin' and e.verified and e.module='ppg' and e.lock_updated_at=k.updated_at and e.expires_at>now() and e.token_hash=encode(extensions.digest(coalesce(hdr->>'x-ubnb-ppg-entry',''),'sha256'),'hex')) into is_admin;
 if p_action='admin_status' then return jsonb_build_object('ok',true,'admin',is_admin); end if;
 if p_action='list' then
  if not is_admin then return jsonb_build_object('ok',false,'error','Akses reset PIN tidak tersedia.'); end if;
  return jsonb_build_object('ok',true,'requests',(select coalesce(jsonb_agg(x order by x.requested_at desc),'[]'::jsonb) from (select q.request_ref,j.nama,j.kelompok_nama,q.requested_at,q.status,q.expires_at from private.ubnb_pin_recovery_request q join public.jamaah_desa j on j.did=q.did join private.ubnb_login_lock k on k.did=q.did where j.status_sambung='Tetap' and j.tgl_meninggal is null and k.method='pin' and (p_did is null or q.request_ref=p_did) and ((q.status='pending' and q.requested_at>now()-interval '24 hours') or(q.status='issued' and q.expires_at>now())) order by q.requested_at desc limit 200)x));
 end if;
 if p_action in ('issue','reject') then
  if not is_admin then return jsonb_build_object('ok',false,'error','Akses reset PIN tidak tersedia.'); end if;
  select q.did into target_ from private.ubnb_pin_recovery_request q where q.request_ref=p_did;
  if target_ is null or target_=a then return jsonb_build_object('ok',false,'error','Permintaan reset tidak tersedia.');end if;
 else target_:=a;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('ubnb-module-pin:'||target_,0));
 select k.* into l from private.ubnb_login_lock k join public.jamaah_desa j on j.did=k.did where k.did=target_ and k.method='pin' and j.status_sambung='Tetap' and j.tgl_meninggal is null for update of k;
 if not found then return jsonb_build_object('ok',false,'error','Akun tidak tersedia untuk reset PIN.');end if;
 select * into r from private.ubnb_pin_recovery_request where did=target_ for update;
 if p_action='request' then
  select regexp_replace(coalesce(j.nomor_wa,''),'[^0-9]','','g') into wa_ from private.ubnb_pin_recovery_admin o join public.jamaah_desa j on j.did=o.did;
  if wa_ like '0%' then wa_:='62'||substr(wa_,2);end if;
  if coalesce(wa_,'') !~ '^62[0-9]{8,15}$' then return jsonb_build_object('ok',false,'error','Kontak administrator belum tersedia.');end if;
  if exists(select 1 from private.ubnb_pin_recovery_admin where did=a) then return jsonb_build_object('ok',false,'error','Akun pemilik memerlukan pemulihan melalui administrator sistem.');end if;
  if r.status='pending' and r.requested_at>now()-interval '24 hours' then return jsonb_build_object('ok',true,'status','pending','request_ref',r.request_ref,'wa',wa_);end if;
  if r.status='issued' and r.expires_at>now() then return jsonb_build_object('ok',true,'status','issued','request_ref',r.request_ref,'wa',wa_);end if;
  if r.requested_at>now()-interval '5 minutes' then return jsonb_build_object('ok',false,'error','Silakan tunggu sebelum mengajukan kembali.');end if;
  ref_:=encode(extensions.gen_random_bytes(16),'hex');
  insert into private.ubnb_pin_recovery_request(did,status,requested_at,request_ref) values(a,'pending',now(),ref_)
  on conflict(did) do update set status='pending',requested_at=now(),request_ref=ref_,approved_by=null,approved_at=null,expires_at=null,code_hash=null,attempts=0,completed_at=null;
  return jsonb_build_object('ok',true,'status','pending','request_ref',ref_,'wa',wa_);
 elsif p_action in ('issue','reject') then
  if r.status is distinct from 'pending' or r.requested_at<=now()-interval '24 hours' then return jsonb_build_object('ok',false,'error','Permintaan sudah diproses atau kedaluwarsa.');end if;
  if p_action='reject' then update private.ubnb_pin_recovery_request set status='rejected',approved_by=a,approved_at=now(),code_hash=null where did=target_;return jsonb_build_object('ok',true);end if;
  code_:=upper(encode(extensions.gen_random_bytes(8),'hex'));
  update private.ubnb_pin_recovery_request set status='issued',approved_by=a,approved_at=now(),expires_at=now()+interval '15 minutes',code_hash=encode(extensions.digest(code_,'sha256'),'hex'),attempts=0 where did=target_;
  return jsonb_build_object('ok',true,'code',code_,'expires_at',now()+interval '15 minutes');
 elsif p_action='redeem' then
  if r.status is distinct from 'issued' or r.expires_at<=now() or r.attempts>=5 then return jsonb_build_object('ok',false,'error','Kode reset tidak berlaku. Ajukan permintaan baru.');end if;
  if coalesce(p_pin,'')!~'^[0-9]{6}$' or p_confirm is distinct from p_pin then return jsonb_build_object('ok',false,'error','PIN baru harus 6 angka dan konfirmasi harus sama.');end if;
  if coalesce(p_code,'')!~'^[A-Fa-f0-9]{16}$' or encode(extensions.digest(upper(p_code),'sha256'),'hex') is distinct from r.code_hash then
   update private.ubnb_pin_recovery_request set attempts=attempts+1,status=case when attempts+1>=5 then 'locked' else status end,code_hash=case when attempts+1>=5 then null else code_hash end where did=a;
   return jsonb_build_object('ok',false,'error','Kode reset salah atau tidak berlaku.');
  end if;
  hash_:=extensions.crypt(p_pin,extensions.gen_salt('bf',10));
  update private.ubnb_login_lock set pin_hash=hash_,updated_at=clock_timestamp(),last_verified_at=null where did=a;
  update private.ppg_review_pin set pin_hash=hash_ where did=a;
  delete from private.ppg_online_entry where did=a;
  delete from private.ppg_online_pin_session where did=a;
  delete from private.ppg_review_session where did=a;
  delete from private.dk_attendance_session where pengurus_did=a;
  delete from private.ubnb_login_unlock_grant where did=a;
  delete from private.ppg_review_pin_limit where bucket=encode(extensions.digest('ppg-online-account:'||a,'sha256'),'hex');
  update private.ubnb_pin_recovery_request set status='completed',code_hash=null,completed_at=now() where did=a;
  return jsonb_build_object('ok',true);
 end if;
 return jsonb_build_object('ok',false,'error','Tindakan tidak tersedia.');
end $body$;
revoke all on function public.ubnb_pin_recovery(text,text,text,text,text) from public;
grant execute on function public.ubnb_pin_recovery(text,text,text,text,text) to anon,authenticated;
