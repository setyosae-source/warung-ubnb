CREATE OR REPLACE FUNCTION public.ppg_review_identity()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); ctx jsonb; ident private.ubnb_absen_id%rowtype; tok text; isparent boolean; nm text;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select nama into nm from public.jamaah_desa where did=a;
ctx:=private.kbm_family_context(a);
isparent:=exists(select 1 from jsonb_array_elements(coalesce(ctx->'parents','[]'::jsonb)) x where x->>'did'=a) and jsonb_array_length(coalesce(ctx->'children','[]'::jsonb))>0;
if isparent then
select * into ident from private.ubnb_absen_id where jamaah_did=a and retired_at is null order by id desc limit 1;
if found then
tok:=encode(extensions.gen_random_bytes(32),'hex');
insert into private.kbm_family_session(token_hash,identifier_id,member_did,scope,expires_at) values(encode(extensions.digest(tok,'sha256'),'hex'),ident.id,a,ctx->>'group',now()+interval '2 hours');
end if;end if;
return jsonb_build_object('ok',true,'did',a,'name',nm,'group',(select kelompok_nama from public.jamaah_desa where did=a),'pin_set',exists(select 1 from private.ppg_review_pin where did=a),'parent',isparent,'family_token',tok,'staff',public.ppg_owner_can_manage(a) or exists(select 1 from private.ppg_review_class_options(a)) or exists(select 1 from unnest(array['DESA','PW1','PW2','PW3','PW4']) g where public.ppg_state_can_access(a,g,false)) or exists(select 1 from public.ubnb_pengurus where did=a and aktif and dapukan in ('BK Desa','BK Kelompok')));
end $function$
;

create or replace function public.ppg_review_push(p_action text,p_subscription jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text; v_endpoint text:=p_subscription->>'endpoint';
begin
 if p_action='remove' then
 a:=private.ppg_review_operational_actor();
 if a is null then return jsonb_build_object('ok',false,'error','Sesi tidak valid');end if;
 delete from private.ppg_review_push_subscription s where s.endpoint=v_endpoint and did=a;
 return jsonb_build_object('ok',true);
 end if;
 a:=private.ppg_review_actor();
 if a is null then return jsonb_build_object('ok',false,'error','Buka komunikasi dengan PIN terlebih dahulu');end if;
 -- Limit to browser push providers, preventing server-side requests to arbitrary URLs.
 if p_action<>'save' or v_endpoint is null or length(v_endpoint)>3000 or v_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/' or
 coalesce(p_subscription->'keys'->>'p256dh','')!~'^[A-Za-z0-9_-]{87}=?$' or coalesce(p_subscription->'keys'->>'auth','')!~'^[A-Za-z0-9_-]{22}={0,2}$' then
 return jsonb_build_object('ok',false,'error','Subscription push tidak valid');end if;
 if (select count(*) from private.ppg_review_push_subscription where did=a and ppg_review_push_subscription.endpoint<>v_endpoint)>=10 then return jsonb_build_object('ok',false,'error','Batas 10 perangkat tercapai');end if;
 insert into private.ppg_review_push_subscription(endpoint,did,subscription) values(v_endpoint,a,p_subscription)
 on conflict(endpoint) do update set did=excluded.did,subscription=excluded.subscription,updated_at=now();
 return jsonb_build_object('ok',true);
end $$;
