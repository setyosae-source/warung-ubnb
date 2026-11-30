-- Synthetic fixtures only. Keep the rollback: no notifications or operational rows are committed.
begin;
create temp table online_uat_result(test text,passed boolean);
do $uat$
declare suffix text:=replace(gen_random_uuid()::text,'-','');a text;b text;child text;fam bigint;sa jsonb;sb jsonb;d jsonb;entry_a jsonb;entry_b jsonb;pinentry jsonb;hdr jsonb;sid text;
begin
 a:='UAT-Online-P-'||suffix;b:='UAT-Online-T-'||suffix;child:='UAT-Online-K-'||suffix;
 insert into public.keluarga(nama_kk) values('UAT Parent '||suffix) returning id into fam;
 insert into public.jamaah_desa(did,nama,kelompok_nama,status_sambung,status_nikah,jenis_kelamin,keluarga_id) values(a,'UAT Parent '||suffix,'PW4','Tetap','Menikah','L',fam),(b,'UAT Teacher '||suffix,'PW4','Tetap','Belum Menikah','P',null);
 insert into public.jamaah_desa(did,nama,kelompok_nama,status_sambung,status_nikah,jenis_kelamin,keluarga_id,kelas_kbm) values(child,'UAT Child '||suffix,'PW4','Tetap','Belum Menikah','P',fam,'Kelas A');
 update public.keluarga set jamaah_did=a where id=fam;
 insert into public.ppg_state(scope,owner_did,state_key,payload) values('PW4','','ubnb_ppg_v46_teacher_classes',jsonb_build_object(b,jsonb_build_array('Cabe Rawit Tahap A'))) on conflict(scope,owner_did,state_key) do update set payload=public.ppg_state.payload||excluded.payload;
 sa:=public.ppg_online_select(a);assert (sa->>'ok')::boolean,'Select name without PIN';assert not sa?'family_token' and not sa?'entry_token','Selection reveals no module data';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',sa->>'token')::text,true);
 d:=public.ppg_online_access('ppg');assert (d->>'ok')::boolean and not (d->>'enabled')::boolean,'PIN checked only at module entry';
 assert not (public.ppg_online_identity()->>'ok')::boolean,'No PPG data before module entry';
 entry_a:=public.ppg_online_access('ppg','skip');assert (entry_a->>'ok')::boolean and (entry_a->'identity'->>'parent')::boolean,'Set later grants parent mode';
 hdr:=jsonb_build_object('x-ubnb-ppg-session',sa->>'token','x-ubnb-ppg-entry',entry_a->>'entry_token');perform set_config('request.headers',hdr::text,true);
 assert (public.ppg_online_family_extra(entry_a->'identity'->>'family_token','2026-11')->>'ok')::boolean,'Set later permits family report';
 d:=public.ppg_online_personal_report('2026-11');assert (d->>'ok')::boolean and d->>'did'=a,'Personal report belongs to selected account';
 assert not (public.ppg_online_personal_report('2026-13')->>'ok')::boolean,'Reject invalid month';
 assert not (public.ppg_online_personal_report(null)->>'ok')::boolean,'Reject null month';
 assert not (public.ppg_online_personal_report('2099-01')->>'ok')::boolean,'Reject future month';
 assert not (public.ppg_online_chat('list')->>'ok')::boolean,'Set later cannot read communication';
 assert not (public.ppg_online_children()->>'ok')::boolean,'Set later cannot inspect communication contacts';
 assert not (public.ppg_online_push('save','{}')->>'ok')::boolean,'Set later cannot enroll private push';
 d:=public.ppg_online_access('ppg');assert not (d->>'enabled')::boolean,'Next visit still prompts before PIN is configured';
 -- PIN for a parent is the same canonical account lock as Database, independent of pengurus membership.
 assert not (public.ppg_online_access('ppg','set','123456','654321')->>'ok')::boolean,'PIN confirmation';
 pinentry:=public.ppg_online_access('ppg','set','123456','123456');assert (pinentry->>'ok')::boolean and (pinentry->>'verified')::boolean,'Canonical PIN setup';
 assert exists(select 1 from private.ubnb_login_lock where did=a and method='pin' and pin_hash<>'123456' and extensions.crypt('123456',pin_hash)=pin_hash),'Canonical hash reused across modules';
 assert private.ppg_online_actor() is null,'Unprotected old entry invalidated by PIN setup';
 assert not (public.ppg_online_access('database','skip')->>'ok')::boolean,'Existing PIN cannot be skipped in Database';
 assert not (public.ppg_online_access('database','verify','000000')->>'ok')::boolean,'Wrong Database PIN rejected';
 d:=public.ppg_online_access('database','verify','123456');assert (d->>'ok')::boolean,'Same account PIN enters Database';
 -- Correctly encode headers below; a Database grant cannot authorize PPG.
 perform set_config('request.headers',(hdr||jsonb_build_object('x-ubnb-ppg-entry',d->>'entry_token'))::text,true);
 assert private.ppg_online_actor() is null,'Database entry cannot substitute PPG entry';
 d:=public.ppg_online_access('ppg','verify','123456');assert (d->>'ok')::boolean,'Same account PIN enters PPG';
 hdr:=jsonb_build_object('x-ubnb-ppg-session',sa->>'token','x-ubnb-ppg-entry',d->>'entry_token','x-ubnb-ppg-pin',d->>'pin_token');perform set_config('request.headers',hdr::text,true);
 assert (public.ppg_online_chat('list')->>'ok')::boolean,'Verified module PIN permits communication without a second PIN';
 assert not (public.ppg_online_access('ppg','set','654321','654321')->>'ok')::boolean,'Name selection cannot replace existing PIN';
 sb:=public.ppg_online_select(b);perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',sb->>'token')::text,true);
 entry_b:=public.ppg_online_access('ppg','skip');assert (entry_b->>'ok')::boolean and (entry_b->'identity'->>'staff')::boolean,'Set later permits teacher mode';
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',sb->>'token','x-ubnb-ppg-entry',entry_b->>'entry_token')::text,true);
 d:=public.ppg_online_personal_report('2026-11');assert (d->>'ok')::boolean and d->>'did'=b,'Teacher without children has own report';
 d:=public.ppg_online_open_class('PW4','Cabe Rawit Tahap A','2020-01-02');assert (d->>'ok')::boolean,'Set later permits assigned teacher class operations';sid:=d->>'id';
 assert exists(select 1 from public.ppg_class_session where session_id=sid),'Class mirror preserved';
 assert not (public.ppg_online_chat('list')->>'ok')::boolean,'Teacher still needs PIN for communication';
 perform set_config('request.headers',(hdr||jsonb_build_object('x-ubnb-ppg-session',sb->>'token'))::text,true);
 assert private.ppg_online_actor() is null,'Entry cannot be used with a different selected account';
 assert not (public.ppg_online_personal_report('2026-11')->>'ok')::boolean,'Personal report rejects cross-account entry';
 assert not has_table_privilege('anon','private.ppg_online_entry','select'),'Module entries private';
 insert into online_uat_result values('Name selection, per-module PIN, repeat reminder, skip permissions, mandatory private PIN, canonical account lock and entry isolation',true);
end $uat$;
select * from online_uat_result;
rollback;
