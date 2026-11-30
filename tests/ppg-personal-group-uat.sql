-- Synthetic subjects, messages and publications; all writes are rolled back.
begin;
create temp table ppg_v15_result(test text,passed boolean);
do $test$
declare suffix text:=replace(gen_random_uuid()::text,'-',''); a text; p text; k text; b text; f bigint; selected jsonb; entryj jsonb; h jsonb; r jsonb; pub bigint; t uuid;
begin
 a:='UAT-V15-A-'||suffix;p:='UAT-V15-P-'||suffix;k:='UAT-V15-K-'||suffix;b:='UAT-V15-B-'||suffix;
 insert into public.keluarga(nama_kk) values('UAT V15 Family '||suffix) returning id into f;
 insert into public.jamaah_desa(did,nama,kelompok_nama,status_sambung,status_nikah,jenis_kelamin,keluarga_id,kelas_kbm) values
 (a,'UAT V15 Individual '||suffix,'PW4','Tetap','Menikah','L',null,null),
 (p,'UAT V15 Parent '||suffix,'PW4','Tetap','Menikah','L',f,null),
 (k,'UAT V15 Child '||suffix,'PW4','Tetap','Belum Menikah','P',f,'Kelas A'),
 (b,'UAT V15 Other '||suffix,'PW1','Tetap','Menikah','L',null,null);
 update public.keluarga set jamaah_did=p where id=f;
 insert into public.ubnb_pengurus(did,dapukan,level,kelompok_nama,aktif) values(a,'MT Kelompok','kelompok','PW4',true);
 selected:=public.ppg_online_select(a);
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',selected->>'token')::text,true);
 entryj:=public.ppg_online_access('ppg','set','123456','123456');assert (entryj->>'ok')::boolean,'Synthetic PIN setup';
 h:=jsonb_build_object('x-ubnb-ppg-session',selected->>'token','x-ubnb-ppg-entry',entryj->>'entry_token','x-ubnb-ppg-pin',entryj->>'pin_token');perform set_config('request.headers',h::text,true);
 r:=public.ppg_online_personal_report('2026-11');assert r->'snapshot'='null'::jsonb,'No unpublished PDF substituted';
 assert not (public.raport_v2_publish(a,'invalid','PW4','2026-11-01','2026-11-28')->>'ok')::boolean,'Invalid publication grant denied';
 assert not (public.raport_v2_publish(a,entryj->>'grant_token','PW1','2026-11-01','2026-11-28')->>'ok')::boolean,'Foreign scope denied';
 r:=public.raport_v2_publish(a,entryj->>'grant_token','PW4','2026-11-01','2026-11-28');assert (r->>'ok')::boolean and (r->>'personal_documents')::int>0,'Publication includes individual documents';
 select max(id) into pub from private.raport_v2_publication where scope='PW4';
 assert exists(select 1 from private.raport_v2_document where publication_id=pub and subject_key='P:'||a and (snapshot->>'personal')::boolean and jsonb_array_length(snapshot->'parents')=1 and jsonb_array_length(snapshot->'children')=0),'Individual snapshot without child';
 assert exists(select 1 from private.raport_v2_document where publication_id=pub and subject_key='F:'||f::text),'Existing family report retained';
 assert not exists(select 1 from private.raport_v2_document where publication_id=pub and subject_key='P:'||p),'Parent not duplicated as individual';
 assert not exists(select 1 from private.raport_v2_document where publication_id=pub and subject_key='P:'||b),'Individual from another group excluded';
 r:=public.ppg_online_personal_report('2026-11');assert r->'snapshot'->>'name'='UAT V15 Individual '||suffix,'Own published PDF returned';
 r:=public.ppg_online_personal_report('2026-10');assert r->'snapshot'='null'::jsonb,'Month selection does not return unrelated publication';
 insert into private.ppg_review_thread(child_did,creator_did,topic) values(k,a,'UAT V15 Group') returning id into t;
 insert into private.ppg_review_participant(thread_id,did) values(t,a),(t,p);
 insert into private.ppg_review_message(thread_id,sender_did,body) values(t,p,'UAT latest message');
 r:=public.ppg_online_chat('list');assert exists(select 1 from jsonb_array_elements(r->'threads') x where x->>'id'=t::text and x->>'last_body'='UAT latest message' and x->>'last_at' is not null),'Group preview includes latest message for participant';
 assert (public.ppg_online_chat('read',null,t)->>'ok')::boolean,'Participant reads group';
 selected:=public.ppg_online_select(b);
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',selected->>'token')::text,true);
 entryj:=public.ppg_online_access('ppg','set','123456','123456');
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',selected->>'token','x-ubnb-ppg-entry',entryj->>'entry_token','x-ubnb-ppg-pin',entryj->>'pin_token')::text,true);
 r:=public.ppg_online_personal_report('2026-11');assert r->'snapshot'='null'::jsonb,'Other account cannot retrieve first account PDF';
 r:=public.ppg_online_chat('list');assert not exists(select 1 from jsonb_array_elements(r->'threads') x where x->>'id'=t::text),'Nonparticipant cannot see group preview';
 assert not (public.ppg_online_chat('read',null,t)->>'ok')::boolean,'Nonparticipant cannot read group';
 perform set_config('request.headers',h::text,true);perform set_config('request.headers','{}',true);
 assert not (public.ppg_online_personal_report('2026-11')->>'ok')::boolean,'No session denied personal PDF';
 assert not (public.ppg_online_chat('list')->>'ok')::boolean,'No session denied group previews';
 insert into ppg_v15_result values('Individual publication, family compatibility, scope and identity isolation, participant-only group previews',true);
end $test$;
select * from ppg_v15_result;
rollback;
