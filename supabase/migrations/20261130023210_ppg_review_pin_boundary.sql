-- Every private call binds the PIN session to the current, live operational identity.
create or replace function private.ppg_review_actor() returns text
language sql stable security definer set search_path='' as $$
 select j.did from private.ppg_review_pin_session s join public.jamaah_desa j on j.did=s.did
 where s.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-pin',''),'sha256'),'hex')
 and s.expires_at>now() and j.status_sambung='Tetap' and j.tgl_meninggal is null
 and j.did=private.ppg_review_operational_actor()
$$;
-- The retired V1.1 endpoint must not bypass account throttling on the new unlock endpoint.
create or replace function public.ppg_review_pin_login(p_name text,p_pin text,p_code text default null) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('ok',false,'error','Versi login berubah. Muat ulang halaman review dan pilih nama Anda.')
$$;
