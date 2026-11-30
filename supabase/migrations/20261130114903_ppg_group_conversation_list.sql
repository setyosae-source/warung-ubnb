CREATE OR REPLACE FUNCTION public.ppg_online_chat(p_action text, p_child text DEFAULT NULL::text, p_thread uuid DEFAULT NULL::uuid, p_recipients text[] DEFAULT NULL::text[], p_topic text DEFAULT NULL::text, p_body text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_private_actor(); tid uuid; cs jsonb; rs jsonb;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
if p_action='contacts' then return private.ppg_online_contacts(p_child);end if;
if p_action='list' then
select coalesce(jsonb_agg(jsonb_build_object(
'id',t.id,'topic',t.topic,'child_did',t.child_did,'child_name',j.nama,'created_at',t.created_at,
'last_body',left(last_message.body,160),'last_at',coalesce(last_message.created_at,t.created_at),
'unread',(select count(*) from private.ppg_review_message m where m.thread_id=t.id and m.sender_did<>a and m.created_at>coalesce(p.last_read,'-infinity'::timestamptz)),
'participants',(select jsonb_agg(k.nama order by k.nama) from private.ppg_review_participant v join public.jamaah_desa k on k.did=v.did where v.thread_id=t.id)
) order by coalesce(last_message.created_at,t.created_at) desc,t.id),'[]'::jsonb) into rs
from private.ppg_review_participant p join private.ppg_review_thread t on t.id=p.thread_id join public.jamaah_desa j on j.did=t.child_did
left join lateral(select m.body,m.created_at from private.ppg_review_message m where m.thread_id=t.id order by m.id desc limit 1) last_message on true
where p.did=a;
return jsonb_build_object('ok',true,'threads',rs,'actor',a);
elsif p_action='create' then
cs:=private.ppg_online_contacts(p_child);
if not coalesce((cs->>'ok')::boolean,false) then return cs;end if;
if coalesce(cardinality(p_recipients),0) not between 1 and 3 or length(trim(coalesce(p_topic,''))) not between 1 and 160 or exists(select 1 from unnest(p_recipients) x where x is null or not exists(select 1 from jsonb_array_elements(cs->'contacts') y where y->>'did'=x)) then return jsonb_build_object('ok',false,'error','Peserta atau topik tidak valid');end if;
insert into private.ppg_review_thread(child_did,creator_did,topic) values(p_child,a,trim(p_topic)) returning id into tid;
insert into private.ppg_review_participant(thread_id,did) select tid,x from (select distinct unnest(p_recipients||array[a]) x) z;
return jsonb_build_object('ok',true,'id',tid);
end if;
if not exists(select 1 from private.ppg_review_participant where thread_id=p_thread and did=a) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
if p_action='read' then
select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender',j.nama,'mine',m.sender_did=a,'body',m.body,'created_at',m.created_at) order by m.id),'[]'::jsonb) into rs from (select * from private.ppg_review_message where thread_id=p_thread order by id desc limit 200) m join public.jamaah_desa j on j.did=m.sender_did;
update private.ppg_review_participant set last_read=now() where thread_id=p_thread and did=a;
return jsonb_build_object('ok',true,'messages',rs);
elsif p_action='send' then
if length(trim(coalesce(p_body,''))) not between 1 and 4000 then return jsonb_build_object('ok',false,'error','Pesan tidak valid');end if;
insert into private.ppg_review_message(thread_id,sender_did,body) values(p_thread,a,trim(p_body));
return jsonb_build_object('ok',true);
end if;
return jsonb_build_object('ok',false,'error','Aksi tidak tersedia');
end $function$
;
revoke all on function public.ppg_online_chat(text,text,uuid,text[],text,text) from public,anon,authenticated;
grant execute on function public.ppg_online_chat(text,text,uuid,text[],text,text) to anon,authenticated;