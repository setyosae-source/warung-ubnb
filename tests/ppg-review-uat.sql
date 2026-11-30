-- Run as database owner. Every fixture and mutation is rolled back.
-- No real account credentials, messages, or push deliveries are used.
begin;
create temp table ppg_uat_result(test text,passed boolean);
do $uat$
declare
 suffix text:=replace(gen_random_uuid()::text,'-','');
 pa text; te text; ot text; ki text; fam bigint; d jsonb; r jsonb; login_a jsonb; login_b jsonb; pin_a text; pin_b text; login_o jsonb; pin_o text; i int;
 sid text; rev text; snap jsonb; opts jsonb; ct text; contacts jsonb; thread uuid; mid bigint; job uuid;
 sub jsonb:=jsonb_build_object('endpoint','https://fcm.googleapis.com/fcm/send/ppg-uat','keys',jsonb_build_object('p256dh',repeat('A',87),'auth',repeat('A',22)));
begin
 pa:='UAT-P-'||suffix;te:='UAT-T-'||suffix;ot:='UAT-O-'||suffix;ki:='UAT-K-'||suffix;
 insert into public.keluarga(nama_kk) values('UAT Parent '||suffix) returning id into fam;
 insert into public.jamaah_desa(did,nama,nama_kk,kelompok_nama,status_sambung,status_nikah,jenis_kelamin,keluarga_id) values
 (pa,'UAT Parent '||suffix,'UAT Parent '||suffix,'PW4','Tetap','Menikah','L',fam),
 (te,'UAT Teacher '||suffix,null,'PW4','Tetap','Belum Menikah','P',null),
 (ot,'UAT Other '||suffix,null,'PW1','Tetap','Belum Menikah','L',null);
 insert into public.jamaah_desa(did,nama,nama_kk,kelompok_nama,status_sambung,status_nikah,jenis_kelamin,keluarga_id,kelas_kbm) values
 (ki,'UAT Child '||suffix,'UAT Parent '||suffix,'PW4','Tetap','Belum Menikah','P',fam,'Kelas A');
 update public.keluarga set jamaah_did=pa where id=fam;
 insert into public.ppg_state(scope,owner_did,state_key,payload) values('PW4','','ubnb_ppg_v46_teacher_classes',jsonb_build_object(te,jsonb_build_array('Cabe Rawit Tahap A')))
 on conflict(scope,owner_did,state_key) do update set payload=public.ppg_state.payload||excluded.payload;
 d:=public.ppg_review_names('PW4',suffix);
 assert jsonb_array_length(d->'people')=3,'Name search/group filtering';
 assert not (public.ppg_review_login('unknown')->>'ok')::boolean,'Unknown name rejected';
 login_a:=public.ppg_review_login(pa);
 assert (login_a->>'ok')::boolean and (login_a->'identity'->>'parent')::boolean and not (login_a->'identity'->>'staff')::boolean,'Parent detected';
 assert login_a->'identity'->>'family_token' is not null,'Family token issued';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_a->>'token')::text,true);
 assert not (public.ppg_review_chat('list')->>'ok')::boolean,'Operational session must not unlock chat';
 assert not (public.ppg_review_children()->>'ok')::boolean,'Operational session must not reveal private contacts';
 assert not (public.ppg_review_staff_monitor('2026-11')->>'ok')::boolean,'Parent cannot use staff APIs';
 assert not (public.ppg_review_unlock('12345','12345')->>'ok')::boolean,'PIN length';
 assert not (public.ppg_review_unlock('123456','654321')->>'ok')::boolean,'PIN confirmation';
 d:=public.ppg_review_unlock('123456','123456');assert (d->>'ok')::boolean,'PIN enrollment';pin_a:=d->>'token';
 assert exists(select 1 from private.ppg_review_pin where did=pa and pin_hash<>'123456' and extensions.crypt('123456',pin_hash)=pin_hash),'PIN hashed';
 assert not (public.ppg_review_unlock('000000')->>'ok')::boolean,'Wrong PIN rejected';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_a->>'token','x-ubnb-ppg-pin',pin_a)::text,true);
 assert (public.ppg_review_chat('list')->>'ok')::boolean,'PIN unlocks own chat';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-pin',pin_a)::text,true);
 assert (public.ppg_review_identity()->>'ok')::boolean,'Deployed V1.1 PIN identity remains compatible';
 assert (public.ppg_review_pin_login('UAT Parent '||suffix,'123456')->>'ok')::boolean,'Deployed V1.1 PIN login remains compatible';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-pin',pin_a,'x-ubnb-ppg-session','expired')::text,true);
 assert not (public.ppg_review_chat('list')->>'ok')::boolean,'Invalid supplied operational session never falls back';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_a->>'token','x-ubnb-ppg-pin',pin_a)::text,true);

 assert not (public.ppg_review_push('save',sub||jsonb_build_object('endpoint','http://127.0.0.1/internal'))->>'ok')::boolean,'Push SSRF rejected';
 assert (public.ppg_review_push('save',sub)->>'ok')::boolean,'Push save';
 assert (public.ppg_review_push('save',sub)->>'ok')::boolean,'Push registration is idempotent';
 assert (public.ppg_review_push('remove',sub)->>'ok')::boolean,'Push remove';
 login_b:=public.ppg_review_login(te);
 assert (login_b->'identity'->>'staff')::boolean and not (login_b->'identity'->>'parent')::boolean,'Teacher detected';
 assert login_b->'identity'->>'group'='PW4','Teacher without family retains group';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_b->>'token','x-ubnb-ppg-pin',pin_a)::text,true);
 assert not (public.ppg_review_chat('list')->>'ok')::boolean,'Cross-identity PIN rejected';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_b->>'token')::text,true);
 opts:=public.ppg_review_open_class();assert (opts->>'ok')::boolean and jsonb_array_length(opts->'options')=1,'Teacher class assignment';
 assert not (public.ppg_review_open_class('PW1','Cabe Rawit Tahap A','2020-01-02')->>'ok')::boolean,'Foreign group creation rejected';
 assert not (public.ppg_review_open_class('PW4','Cabe Rawit Tahap A',((now() at time zone 'Asia/Jakarta')::date+1))->>'ok')::boolean,'Future date rejected';
 d:=public.ppg_review_open_class('PW4','Cabe Rawit Tahap A','2020-01-02');assert (d->>'ok')::boolean,'Backdate open';sid:=d->>'id';
 assert exists(select 1 from public.ppg_class_session where session_id=sid and scope='PW4'),'New session mirrored atomically';
 assert not (public.ppg_review_open_class('PW4','Cabe Rawit Tahap A','2020-01-02')->>'ok')::boolean,'Duplicate class rejected';
 d:=public.ppg_review_staff_detail('PW4',sid,'2020-01');assert (d->>'eligibleEditor')::boolean,'Session owner editor';rev:=d->>'revision';
 assert not (public.ppg_review_staff_edit('PW4',sid,'2020-01','outdated','UAT reason','2020-01-03',null)->>'ok')::boolean,'Stale revision rejected';
 d:=public.ppg_review_staff_edit('PW4',sid,'2020-01',rev,'UAT correction','2020-01-03',jsonb_build_array(jsonb_build_object('did',ki,'status','Hadir')));
 assert (d->>'ok')::boolean,'Date and student attendance save';
 assert exists(select 1 from public.ppg_class_session where session_id=sid and session_date='2020-01-03' and payload->'students'@>jsonb_build_array(jsonb_build_object('did',ki,'status','Hadir'))),'Attendance mirror consistency';
 d:=public.ppg_review_teacher_attendance('PW4',sid,'2020-01');rev:=d->>'revision';
 d:=public.ppg_review_teacher_attendance('PW4',sid,'2020-01',rev,jsonb_build_array(jsonb_build_object('did',te,'status','Izin')),'UAT teacher attendance');assert (d->>'ok')::boolean,'Teacher attendance save';
 d:=public.ppg_review_learning('PW4',sid,'2020-01');rev:=d->>'revision';
 d:=public.ppg_review_learning('PW4',sid,'2020-01',rev,'UAT material',jsonb_build_array(jsonb_build_object('did',ki,'note','UAT note','material','UAT child material')),true);
 assert (d->>'ok')::boolean,'Learning and finish';
 assert exists(select 1 from public.ppg_class_session where session_id=sid and status='finished' and payload->'studentNotes'->>ki='UAT note'),'Finished session mirror';
 assert (select count(*) from private.ppg_review_edit_log where session_id=sid)=4,'All writes audited';
 -- Use the synthetic parent/teacher's new session for private communication, never a real recipient.
 d:=public.ppg_review_unlock('654321','654321');assert (d->>'ok')::boolean,'Teacher PIN enrollment';pin_b:=d->>'token';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_a->>'token','x-ubnb-ppg-pin',pin_a)::text,true);
 contacts:=public.ppg_review_chat('contacts',ki);
 assert exists(select 1 from jsonb_array_elements(contacts->'contacts') x where x->>'did'=te),'Parent can contact assigned teacher';
 d:=public.ppg_review_chat('create',ki,null,array[te],'UAT synthetic room');assert (d->>'ok')::boolean,'Private thread creation';thread:=(d->>'id')::uuid;
 d:=public.ppg_review_chat('send',null,thread,null,null,'UAT synthetic message');assert (d->>'ok')::boolean,'Message send';
 assert not (public.ppg_review_photos('send',thread,null,'invalid')->>'ok')::boolean,'Invalid JPEG rejected';
 assert (public.ppg_review_photos('send',thread,null,'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==')->>'ok')::boolean,'Private photo send';
 d:=public.ppg_review_photos('list',thread);assert jsonb_array_length(d->'photos')=1,'Private photo list';
 d:=public.ppg_review_photos('get',thread,(d->'photos'->0->>'id')::uuid);
 assert (d->>'ok')::boolean and octet_length(decode(d->>'jpeg','base64'))>0,'Private photo retrieve';

 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_b->>'token','x-ubnb-ppg-pin',pin_b)::text,true);
 assert (public.ppg_review_chat('read',null,thread)->>'ok')::boolean,'Recipient read';
 assert (public.ppg_review_followup('create',thread,null,'UAT task',te,'2020-02-01')->>'ok')::boolean,'Followup create';
 d:=public.ppg_review_followup('list',thread);assert jsonb_array_length(d->'tasks')=1,'Followup list';
 assert (public.ppg_review_followup('close',thread,(d->'tasks'->0->>'id')::uuid)->>'ok')::boolean,'Followup close';
 -- No fake push is sent: pg_net HTTP work is only executed after COMMIT; this entire test rolls back.
 assert (public.ppg_review_push('save',sub)->>'ok')::boolean,'Teacher push subscription';
 update private.ppg_review_participant set last_read=now()-interval '1 second' where thread_id=thread and did=te;
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_a->>'token','x-ubnb-ppg-pin',pin_a)::text,true);
 assert (public.ppg_review_chat('send',null,thread,null,null,'UAT queued push')->>'ok')::boolean,'Queue-triggering message';
 assert exists(select 1 from private.ppg_review_push_job j join private.ppg_review_message m on m.id=j.message_id where m.thread_id=thread),'Push queued transactionally';
 select j.id into job from private.ppg_review_push_job j join private.ppg_review_message m on m.id=j.message_id where m.thread_id=thread;
 assert not (public.ppg_review_push_claim(job,'wrong')->>'ok')::boolean,'Push job capability required';
 select public.ppg_review_push_claim(id,capability) into d from private.ppg_review_push_job where id=job;
 assert (d->>'ok')::boolean and jsonb_array_length(d->'targets')=1,'Push targets recipient only';
 select public.ppg_review_push_complete(id,capability,'[]') into d from private.ppg_review_push_job where id=job;
 assert (d->>'ok')::boolean,'Push delivery acknowledgement';
 login_o:=public.ppg_review_login(ot);
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_o->>'token','cf-connecting-ip','192.0.2.1')::text,true);
 d:=public.ppg_review_unlock('112233','112233');assert (d->>'ok')::boolean,'Outsider synthetic PIN setup';pin_o:=d->>'token';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_o->>'token','x-ubnb-ppg-pin',pin_o)::text,true);
 assert not (public.ppg_review_chat('read',null,thread)->>'ok')::boolean,'Non-participant cannot read';
 assert not (public.ppg_review_chat('send',null,thread,null,null,'unauthorized')->>'ok')::boolean,'Non-participant cannot send';
 assert not (public.ppg_review_photos('list',thread)->>'ok')::boolean,'Non-participant cannot list photos';
 assert not (public.ppg_review_followup('list',thread)->>'ok')::boolean,'Non-participant cannot list followups';
 assert not (public.ppg_review_staff_detail('PW4',sid,'2020-01')->>'ok')::boolean,'Outsider cannot inspect class';

 for i in 1..11 loop
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_o->>'token','cf-connecting-ip','192.0.2.'||(i+1)::text)::text,true);
 d:=public.ppg_review_unlock('000000');
 end loop;
 assert d->>'error' like 'Terlalu banyak%','Account throttling survives different IPs';
 assert not (public.ppg_review_pin_login('UAT Other '||suffix,'112233')->>'ok')::boolean,'Legacy endpoint shares account throttle';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',login_a->>'token','x-ubnb-ppg-pin',pin_a)::text,true);

 assert not has_function_privilege('anon','public.ppg_review_push_claim(uuid,text)','execute'),'Anon cannot claim jobs';
 assert not has_table_privilege('anon','private.ppg_review_pin','select'),'PIN table private';
 assert not has_table_privilege('anon','private.ppg_review_push_subscription','select'),'Subscriptions private';
 assert (public.ppg_review_pin_logout()->>'ok')::boolean,'Lock PIN session';
 assert not (public.ppg_review_chat('read',null,thread)->>'ok')::boolean,'Revoked PIN denied';
 -- Parent also assigned as teacher: both modes detected from database assignments.
 update public.ppg_state set payload=payload||jsonb_build_object(pa,jsonb_build_array('Kelas B')) where scope='PW4' and owner_did='' and state_key='ubnb_ppg_v46_teacher_classes';
 d:=public.ppg_review_identity();assert (d->>'parent')::boolean and (d->>'staff')::boolean,'Dual parent/teacher role';
 assert (public.ppg_review_logout()->>'ok')::boolean,'Logout';
 assert private.ppg_review_operational_actor() is null,'Revoked operational session denied';
 insert into ppg_uat_result values('Identity, PIN, access isolation, class lifecycle, concurrency, audit and push queue',true);
end $uat$;
select * from ppg_uat_result;
rollback;
