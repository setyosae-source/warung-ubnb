create or replace function public.ppg_review_push_claim(p_id uuid,p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j private.ppg_review_push_job%rowtype; targets jsonb; tid uuid;
begin
 select * into j from private.ppg_review_push_job where id=p_id and capability=p_token and created_at>now()-interval '24 hours' for update;
 if not found or j.status='done' or (j.status='processing' and j.claimed_at>now()-interval '2 minutes') then return jsonb_build_object('ok',false);end if;
 select thread_id into tid from private.ppg_review_message where id=j.message_id;
 select coalesce(jsonb_agg(jsonb_build_object('endpoint',s.endpoint,'subscription',s.subscription)),'[]') into targets
 from private.ppg_review_push_subscription s join private.ppg_review_participant p on p.did=s.did
 join private.ppg_review_message m on m.thread_id=p.thread_id and m.id=j.message_id
 join public.jamaah_desa a on a.did=s.did and a.status_sambung='Tetap' and a.tgl_meninggal is null
 where p.thread_id=tid and p.did<>m.sender_did and coalesce(p.last_read,'-infinity')<m.created_at and not exists(select 1 from jsonb_array_elements(coalesce(j.result,'[]')) sent where sent->>'endpoint'=s.endpoint and sent->>'status'='sent');
 update private.ppg_review_push_job set status='processing',claimed_at=now() where id=p_id;
 return jsonb_build_object('ok',true,'targets',targets,'url','/ppg-review.html?thread='||tid::text);
end $$;
create or replace function public.ppg_review_push_complete(p_id uuid,p_token text,p_results jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j private.ppg_review_push_job%rowtype; x jsonb;
begin
 select * into j from private.ppg_review_push_job where id=p_id and capability=p_token and status='processing' for update;
 if not found then return jsonb_build_object('ok',false);end if;
 for x in select value from jsonb_array_elements(p_results) loop
 if x->>'status' in ('404','410') then delete from private.ppg_review_push_subscription where endpoint=x->>'endpoint';end if;
 end loop;
 update private.ppg_review_push_job set status=case when exists(select 1 from jsonb_array_elements(p_results) r where r->>'status'='retry') then 'pending' else 'done' end,result=(select coalesce(jsonb_agg(v),'[]') from (select distinct on (v->>'endpoint') v from (select value v,1 priority from jsonb_array_elements(p_results) union all select value,2 from jsonb_array_elements(coalesce(j.result,'[]'))) q order by v->>'endpoint',priority) merged) where id=p_id;
 return jsonb_build_object('ok',true);
end $$;
