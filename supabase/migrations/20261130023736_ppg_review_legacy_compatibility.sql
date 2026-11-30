-- Keep the deployed V1.1 review functional until the V1.2 frontend is merged.
-- A supplied operational header must always validate; no fallback for invalid/expired headers.
create or replace function private.ppg_review_operational_actor() returns text
language sql stable security definer set search_path='' as $$
 select j.did from public.jamaah_desa j where j.status_sambung='Tetap' and j.tgl_meninggal is null and j.did=(
 case when coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session','')<>'' then
 (select s.did from private.ppg_review_session s where s.expires_at>now() and s.token_hash=encode(extensions.digest((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session','sha256'),'hex'))
 else
 (select s.did from private.ppg_review_pin_session s where s.expires_at>now() and s.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-pin',''),'sha256'),'hex'))
 end)
$$;
CREATE OR REPLACE FUNCTION public.ppg_review_pin_login(p_name text, p_pin text, p_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text; n integer; h text; tok text; tries integer; b text; headers jsonb;
begin
headers:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
b:=encode(extensions.digest('ppg-pin:'||coalesce(nullif(headers->>'cf-connecting-ip',''),nullif(split_part(headers->>'x-forwarded-for',',',1),''),inet_client_addr()::text,'unknown'),'sha256'),'hex');
insert into private.ppg_review_pin_limit values(b,now(),1) on conflict(bucket) do update set attempts=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then 1 else private.ppg_review_pin_limit.attempts+1 end,window_start=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then now() else private.ppg_review_pin_limit.window_start end returning attempts into tries;
if tries>10 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Coba lagi setelah 15 menit.');end if;
if p_pin is null or p_pin!~'^[0-9]{6}$' or length(trim(coalesce(p_name,''))) not between 2 and 200 then return jsonb_build_object('ok',false,'error','Nama atau PIN tidak valid');end if;
select count(*),min(did) into n,a from public.jamaah_desa where lower(trim(nama))=lower(trim(p_name)) and status_sambung='Tetap' and tgl_meninggal is null;
if n<>1 then return jsonb_build_object('ok',false,'error','Nama atau PIN tidak valid; gunakan nama lengkap unik');end if;
-- Share the V1.2 per-account throttle even when a legacy browser uses the V1.1 endpoint.
b:=encode(extensions.digest('ppg-v12-account:'||a,'sha256'),'hex');
insert into private.ppg_review_pin_limit values(b,now(),1) on conflict(bucket) do update set attempts=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then 1 else private.ppg_review_pin_limit.attempts+1 end,window_start=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then now() else private.ppg_review_pin_limit.window_start end returning attempts into tries;
if tries>10 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Coba lagi setelah 15 menit.');end if;
perform pg_advisory_xact_lock(hashtextextended('ppg-pin:'||a,0));
select pin_hash into h from private.ppg_review_pin where did=a;
if h is null then
if p_code is null or p_code!~'^[0-9]{4}$' or not exists(select 1 from private.ubnb_absen_id where jamaah_did=a and retired_at is null and absen_code=p_code) then return jsonb_build_object('ok',false,'error','Aktivasi pertama memerlukan kode absen pribadi');end if;
insert into private.ppg_review_pin(did,pin_hash) values(a,extensions.crypt(p_pin,extensions.gen_salt('bf',10)));
elsif extensions.crypt(p_pin,h) is distinct from h then return jsonb_build_object('ok',false,'error','Nama atau PIN tidak valid');end if;
tok:=encode(extensions.gen_random_bytes(32),'hex');
insert into private.ppg_review_pin_session values(encode(extensions.digest(tok,'sha256'),'hex'),a,now()+interval '2 hours');
return jsonb_build_object('ok',true,'token',tok);
end $function$
;
