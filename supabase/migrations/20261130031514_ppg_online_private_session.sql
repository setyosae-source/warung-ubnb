create table private.ppg_online_pin_session(token_hash text primary key,did text not null,expires_at timestamptz not null);
alter table private.ppg_online_pin_session enable row level security;
revoke all on private.ppg_online_pin_session from public,anon,authenticated;
create or replace function private.ppg_online_private_actor() returns text
language sql stable security definer set search_path='' as $$
 select e.did from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did
 where e.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-entry',''),'sha256'),'hex')
 and e.did=private.ppg_online_actor() and e.verified and e.lock_updated_at=l.updated_at
 and exists(select 1 from private.ppg_online_pin_session p where p.did=e.did and p.expires_at>now() and p.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-pin',''),'sha256'),'hex'))
$$;

create or replace function public.ppg_online_access(p_module text,p_action text default 'status',p_pin text default null,p_confirm text default null,p_grant text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_selected_actor(); l private.ubnb_login_lock%rowtype; tok text; ptok text; granttok text; tries int; v_bucket text; verified boolean:=false; hdr jsonb; identityj jsonb; profile jsonb;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Sesi berakhir. Pilih nama kembali.');end if;
 if p_module is null or p_module not in ('database','ppg') then return jsonb_build_object('ok',false,'error','Modul tidak valid');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubnb-module-pin:'||a,0));
 select * into l from private.ubnb_login_lock where did=a for update;
 if p_action='status' then return jsonb_build_object('ok',true,'enabled',l.method is not null,'method',l.method);end if;
 if p_action='skip' then
 if l.method is not null then return jsonb_build_object('ok',false,'error','Kunci sudah aktif. Verifikasi untuk masuk.');end if;
 elsif p_action in ('set','verify') then
 v_bucket:=encode(extensions.digest('ppg-online-account:'||a,'sha256'),'hex');
 insert into private.ppg_review_pin_limit values(v_bucket,now(),1) on conflict(bucket) do update set attempts=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then 1 else private.ppg_review_pin_limit.attempts+1 end,window_start=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then now() else private.ppg_review_pin_limit.window_start end returning attempts into tries;
 if tries>5 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Coba lagi setelah 15 menit.');end if;
 if p_pin is null or p_pin!~'^[0-9]{6}$' then return jsonb_build_object('ok',false,'error','PIN harus tepat 6 angka');end if;
 if p_action='set' then
 if l.method is not null then return jsonb_build_object('ok',false,'error','Kunci sudah aktif. Masukkan PIN existing.');end if;
 if p_confirm is distinct from p_pin then return jsonb_build_object('ok',false,'error','Konfirmasi PIN tidak sama');end if;
 -- Preserve an already enrolled review PIN instead of letting name selection replace it.
 if exists(select 1 from private.ppg_review_pin where did=a and extensions.crypt(p_pin,pin_hash) is distinct from pin_hash) then return jsonb_build_object('ok',false,'error','Gunakan PIN komunikasi yang sudah Anda buat.');end if;
 insert into private.ubnb_login_lock(did,method,pin_hash,prompt_disabled,last_verified_at) values(a,'pin',extensions.crypt(p_pin,extensions.gen_salt('bf',10)),false,now()) on conflict(did) do update set method='pin',pin_hash=excluded.pin_hash,prompt_disabled=false,updated_at=now(),last_verified_at=now();
 select * into l from private.ubnb_login_lock where did=a;
 verified:=true;
 else
 if l.method is distinct from 'pin' or l.pin_hash is null or extensions.crypt(p_pin,l.pin_hash) is distinct from l.pin_hash then return jsonb_build_object('ok',false,'error','PIN Kunci Login salah');end if;
 verified:=true;
 end if;
 elsif p_action='biometric' then
 if l.method is distinct from 'webauthn' or not private.ubnb_login_grant_valid(a,p_grant) then return jsonb_build_object('ok',false,'error','Verifikasi biometrik tidak valid');end if;
 verified:=true;
 else return jsonb_build_object('ok',false,'error','Aksi tidak tersedia');end if;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ppg_online_entry(token_hash,selected_hash,did,module,verified,lock_updated_at,expires_at)
 values(encode(extensions.digest(tok,'sha256'),'hex'),encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session',''),'sha256'),'hex'),a,p_module,verified,l.updated_at,now()+interval '2 hours');
 if verified then
 delete from private.ppg_review_pin_limit where bucket=encode(extensions.digest('ppg-online-account:'||a,'sha256'),'hex');
 ptok:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ppg_online_pin_session(token_hash,did,expires_at) values(encode(extensions.digest(ptok,'sha256'),'hex'),a,now()+interval '2 hours');
 granttok:=private.ubnb_login_issue_grant(a,l.method);
 end if;
 profile:=public.dashboard_pengurus_profile(a);
 if p_module='ppg' then
 hdr:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 perform set_config('request.headers',(hdr||jsonb_build_object('x-ubnb-ppg-entry',tok))::text,true);
 identityj:=public.ppg_online_identity();
 perform set_config('request.headers',hdr::text,true);
 end if;
 return jsonb_build_object('ok',true,'entry_token',tok,'pin_token',ptok,'verified',verified,'identity',identityj,'profile',profile,'grant_token',granttok,'expires_at',now()+interval '2 hours');
end $$;

create or replace function public.ppg_online_pin_logout() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 delete from private.ppg_online_pin_session where token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-pin',''),'sha256'),'hex');
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.ppg_online_pin_logout() from public,anon,authenticated;
grant execute on function public.ppg_online_pin_logout() to anon,authenticated;
