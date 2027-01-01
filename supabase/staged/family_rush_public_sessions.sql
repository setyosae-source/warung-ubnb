alter table private.fr_event drop constraint fr_event_mode_check;
alter table private.fr_event add constraint fr_event_mode_check check(mode in ('live','test','event'));
alter table private.fr_event add column audience text not null default 'ubaid' check(audience in ('ubaid','public'));
alter table private.fr_event add column progression text not null default 'manual' check(progression in ('manual','auto'));
alter table private.fr_event add column registration_minutes int not null default 10 check(registration_minutes between 1 and 180);
alter table private.fr_event add column reveal_seconds int not null default 5 check(reveal_seconds between 3 and 60);
alter table private.fr_event add column reveal_until timestamptz;
alter table private.fr_event add column session_code text unique;
create table private.fr_guest_family(id uuid primary key default extensions.gen_random_uuid(),event_id uuid not null references private.fr_event(id),code text not null check(code ~ '^[A-F0-9]{6}$'),label text not null check(length(label) between 2 and 60),unique(event_id,code));
alter table private.fr_member add column is_guest boolean not null default false;
alter table private.fr_member add column guest_family_id uuid references private.fr_guest_family(id);
alter table private.fr_member add column guest_gender text check(guest_gender in ('male','female'));
create table private.fr_guest_ticket(event_id uuid not null references private.fr_event(id),key_hash text not null,member_id uuid not null references private.fr_member(id),primary key(event_id,key_hash));
create index fr_guest_family_event_idx on private.fr_guest_family(event_id);
create index fr_guest_ticket_member_idx on private.fr_guest_ticket(member_id);
alter table private.fr_guest_family enable row level security;
alter table private.fr_guest_ticket enable row level security;
revoke all on private.fr_guest_family,private.fr_guest_ticket from public,anon,authenticated;
create or replace function private.fr_advance(eid uuid,automatic boolean) returns void language plpgsql security definer set search_path='' as $$
declare e private.fr_event%rowtype;idx int;q jsonb;prep_ int;
begin
 select * into e from private.fr_event where id=eid for update;
 if automatic then
  if e.phase<>'reveal' or e.progression<>'auto' or e.reveal_until is null or now()<e.reveal_until or e.question_no>=jsonb_array_length(e.questions)-1 then return;end if;
 elsif e.phase not in ('ready','reveal') then raise exception 'Tunggu tahap sebelumnya selesai';end if;
 idx:=e.question_no+1;
 if idx>=jsonb_array_length(e.questions) then raise exception 'Semua soal selesai. Klik Tutup Permainan untuk menampilkan podium';end if;
 q:=e.questions->idx;prep_:=case when coalesce(q->>'kind','quiz')='quiz' then 0 else coalesce((q->>'prep')::int,3) end;
 update private.fr_event set phase='question',question_no=idx,question_at=now()+make_interval(secs=>prep_),deadline=case when q->>'pacing'='completion' then null else now()+make_interval(secs=>case when coalesce(q->>'kind','quiz')='quiz' then 10+coalesce((q->>'memory')::int,0) else (q->>'duration')::numeric::int+prep_ end) end,reveal_until=null where id=eid;
end $$;
revoke all on function private.fr_advance(uuid,boolean) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.fr_tick(eid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e private.fr_event%rowtype;q jsonb;penalty_ int:=10000;all_done boolean:=false;
begin
 select * into e from private.fr_event where id=eid;q:=e.questions->e.question_no;
 if e.phase='voting' then update private.fr_event set phase='ready' where id=eid and phase='voting';end if;
 if q->>'pacing'='completion' and e.phase='question' then
  select count(*)>0 and count(*)=count(r.completed_at) into all_done from private.fr_member mm left join private.fr_game_run r on r.member_id=mm.id and r.question_no=e.question_no where mm.event_id=eid;
 end if;
 if e.phase='question' and ((e.deadline is not null and now()>=e.deadline) or all_done) then
  select * into e from private.fr_event where id=eid for update;q:=e.questions->e.question_no;all_done:=false;
  if q->>'pacing'='completion' and e.phase='question' then
   select count(*)>0 and count(*)=count(r.completed_at) into all_done from private.fr_member mm left join private.fr_game_run r on r.member_id=mm.id and r.question_no=e.question_no where mm.event_id=eid;
  end if;
  if e.phase='question' and ((e.deadline is not null and now()>=e.deadline) or all_done) then
   if q->>'pacing'='completion' then
    penalty_:=least(86400000,greatest(10000,extract(epoch from(now()-e.question_at))*1000+1000))::int;
    insert into private.fr_response(member_id,question_no,answer,latency_ms,correct,score_fraction)
    select mm.id,e.question_no,0,case when r.completed_at is not null then r.elapsed_ms else penalty_ end,r.completed_at is not null,r.position::numeric/(q->>'slots')::int
    from private.fr_member mm join private.fr_game_run r on r.member_id=mm.id and r.question_no=e.question_no where mm.event_id=eid on conflict do nothing;
   elsif coalesce(q->>'kind','quiz')='quiz' then
    update private.fr_response r set correct=r.answer=(q->>'correct')::int,score_fraction=case when r.answer=(q->>'correct')::int then 1 else 0 end from private.fr_member mm where mm.id=r.member_id and mm.event_id=eid and r.question_no=e.question_no;
   else
    insert into private.fr_response(member_id,question_no,answer,latency_ms,correct,score_fraction)
    select mm.id,e.question_no,0,round((sum(a.latency_ms)+((q->>'slots')::int-count(a.slot))*10000)::numeric/(q->>'slots')::int)::int,greatest(sum(a.points),0)>=(q->>'slots')::int,least(1,greatest(sum(a.points),0)::numeric/(q->>'slots')::int)
    from private.fr_member mm join private.fr_game_action a on a.member_id=mm.id and a.question_no=e.question_no where mm.event_id=eid group by mm.id on conflict do nothing;
   end if;
   insert into private.fr_team_result(team_id,question_no,correct_ratio,mean_time_ms,answered,members)
   select tt.id,e.question_no,avg(coalesce(r.score_fraction,0)),avg(coalesce(r.latency_ms,penalty_)),count(r.member_id),count(mm.id)
   from private.fr_team tt join private.fr_member mm on mm.team_id=tt.id left join private.fr_response r on r.member_id=mm.id and r.question_no=e.question_no where tt.event_id=eid group by tt.id on conflict do nothing;
   update private.fr_event set phase='reveal',deadline=coalesce(deadline,now()),reveal_until=case when progression='auto' and question_no<jsonb_array_length(questions)-1 then now()+make_interval(secs=>reveal_seconds) else null end where id=eid;
  end if;
 end if;
 select * into e from private.fr_event where id=eid;
 if e.phase='reveal' and e.progression='auto' and e.reveal_until is not null and now()>=e.reveal_until then perform private.fr_advance(eid,true);end if;
end $function$;
CREATE OR REPLACE FUNCTION private.fr_dispatch(p_action text, p_event uuid, p_token text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e private.fr_event%rowtype;m private.fr_member%rowtype;j public.jamaah_desa%rowtype;s private.dk_attendance_session%rowtype;is_admin boolean:=false;is_board boolean:=false;mid uuid;tid uuid;newtoken text;b text;tries int;f record;small_ids text[]:='{}';n int:=0;idx int:=0;ct int;q jsonb;res jsonb;answer_ int;teams_ jsonb;me_ jsonb;lb jsonb;members_ jsonb;questions_ jsonb;slot_ int;choice_ int;elapsed_ numeric;step_ int;points_ int;maxchoice_ int;run_ private.fr_game_run%rowtype;request_ uuid;feedback_ text;minutes_ int;audience_ text;progression_ text;title_ text;code_ text;guestkey_ text;name_ text;family_ private.fr_guest_family%rowtype;guestid_ uuid;gender_ text;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'Permintaan tidak valid';end if;
 if p_action='find_event' then
  code_:=upper(trim(coalesce(p_data->>'code','')));
  if code_ !~ '^[A-F0-9]{6}$' then raise exception 'Masukkan kode sesi enam karakter';end if;
  select * into e from private.fr_event where session_code=code_;
  if not found then raise exception 'Kode sesi tidak ditemukan';end if;
  return jsonb_build_object('ok',true,'id',e.id,'title',e.title,'audience',e.audience);
 end if;
 select exists(select 1 from private.fr_admin_session a join private.fr_owner o on o.did=a.did join private.ppg_online_entry pe on pe.token_hash=a.entry_hash and pe.did=a.did join private.ubnb_login_lock l on l.did=a.did where a.hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex') and a.expires_at>now() and pe.expires_at>now() and pe.verified and l.method is not null and l.updated_at=pe.lock_updated_at) into is_admin;
 if p_action='admin_events' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  return jsonb_build_object('ok',true,'events',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'mode',mode,'phase',phase,'opens_at',opens_at,'closes_at',closes_at) order by created_at desc),'[]') from private.fr_event));
 end if;
 if p_action='create_session' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  title_:=trim(coalesce(p_data->>'title',''));audience_:=coalesce(p_data->>'audience','public');progression_:=coalesce(p_data->>'progression','manual');minutes_:=coalesce((p_data->>'registration_minutes')::int,10);
  if length(title_) not between 3 and 100 or audience_ not in ('public','ubaid') or progression_ not in ('manual','auto') or minutes_ not between 1 and 180 then raise exception 'Periksa judul, peserta, mode soal, dan durasi 1–180 menit';end if;
  select questions into questions_ from private.fr_event where mode='live' order by created_at desc limit 1;
  loop code_:=upper(encode(extensions.gen_random_bytes(3),'hex'));exit when not exists(select 1 from private.fr_event where session_code=code_);end loop;
  insert into private.fr_event(title,mode,opens_at,closes_at,questions,created_by,manual_registration,audience,progression,registration_minutes,session_code)
  values(title_,'event',now(),now()+make_interval(mins=>minutes_),questions_,'owner:'||(select did from private.fr_owner limit 1),true,audience_,progression_,minutes_,code_) returning id into p_event;
 end if;
 if p_action='create_test' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  select questions into questions_ from private.fr_event where mode='live';
  if coalesce((p_data->>'games_only')::boolean,false) then select jsonb_agg(v order by ord) into questions_ from jsonb_array_elements(questions_) with ordinality x(v,ord) where coalesce(v->>'kind','quiz')<>'quiz';if questions_ is null then raise exception 'Bank game belum tersedia';end if;end if;
  insert into private.fr_event(title,mode,opens_at,closes_at,questions,created_by) values(case when coalesce((p_data->>'games_only')::boolean,false) then 'Latihan 5 Game Interaktif' else 'Latihan FAMILY RUSH' end,'test',now(),now()+interval '10 minutes',questions_,'owner:'||(select did from private.fr_owner limit 1)) returning id into p_event;
 end if;
 select * into e from private.fr_event where id=p_event;
 if not found then raise exception 'Acara tidak ditemukan';end if;
 if p_action='guest_join' then
  select * into e from private.fr_event where id=p_event for update;
  if e.audience<>'public' then raise exception 'Sesi ini menggunakan identitas UBAID';end if;
  guestkey_:=p_data->>'device_key';
  if guestkey_ is null or guestkey_ !~ '^[A-Za-z0-9_-]{32,100}$' then raise exception 'Kunci perangkat tidak valid. Muat ulang halaman';end if;
  select t.member_id into mid from private.fr_guest_ticket t where t.event_id=e.id and t.key_hash=encode(extensions.digest(guestkey_,'sha256'),'hex');
  if mid is null then
   if (e.manual_registration and e.registration_opened_at is null) or e.phase<>'registration' or now()<e.opens_at or now()>=e.closes_at then raise exception 'Pendaftaran belum dibuka atau sudah ditutup';end if;
   name_:=regexp_replace(trim(coalesce(p_data->>'name','')),'[[:cntrl:]]','','g');gender_:=nullif(p_data->>'gender','');
   if length(name_) not between 2 and 80 or (gender_ is not null and gender_ not in ('male','female')) then raise exception 'Isi nama 2–80 karakter dan pilih tokoh';end if;
   guestid_:=extensions.gen_random_uuid();code_:=upper(trim(coalesce(p_data->>'family_code','')));
   if coalesce(p_data->>'group_mode','solo')='join' then
    select * into family_ from private.fr_guest_family where event_id=e.id and code=code_;
    if not found then raise exception 'Kode keluarga/tim tidak ditemukan pada sesi ini';end if;
   elsif p_data->>'group_mode'='create' then
    title_:=regexp_replace(trim(coalesce(p_data->>'family_name','')),'[[:cntrl:]]','','g');if length(title_) not between 2 and 60 then raise exception 'Isi nama keluarga/tim 2–60 karakter';end if;
    loop code_:=upper(encode(extensions.gen_random_bytes(3),'hex'));exit when not exists(select 1 from private.fr_guest_family where event_id=e.id and code=code_);end loop;
    insert into private.fr_guest_family(event_id,code,label) values(e.id,code_,title_) returning * into family_;
   elsif coalesce(p_data->>'group_mode','solo')<>'solo' then raise exception 'Pilihan kelompok tidak valid';end if;
   insert into private.fr_member(event_id,did,name,family_key,family_name,is_guest,guest_family_id,guest_gender)
   values(e.id,'guest:'||guestid_::text,name_,case when family_.id is null then 'guest-solo:'||guestid_::text else 'guest-family:'||family_.id::text end,coalesce(family_.label,name_),true,family_.id,gender_) returning id into mid;
   insert into private.fr_guest_ticket(event_id,key_hash,member_id) values(e.id,encode(extensions.digest(guestkey_,'sha256'),'hex'),mid);
  end if;
  newtoken:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.fr_session values(encode(extensions.digest(newtoken,'sha256'),'hex'),mid,greatest(e.closes_at,now())+interval '8 hours');
  return jsonb_build_object('ok',true,'token',newtoken,'event',e.id);
 end if;
 if p_action='join' then
  if e.audience<>'ubaid' then raise exception 'Gunakan pendaftaran peserta umum';end if;
  -- Per-name throttling avoids blocking a shared mosque Wi-Fi network.
  b:='fr:'||e.id||':'||encode(extensions.digest(coalesce(nullif(p_data->>'did',''),nullif(p_data->>'code',''),lower(trim(coalesce(p_data->>'name','')))),'sha256'),'hex');
  insert into private.fr_limit(bucket) values(b) on conflict(bucket) do update set attempts=case when private.fr_limit.at<now()-interval '5 minutes' then 1 else private.fr_limit.attempts+1 end,at=case when private.fr_limit.at<now()-interval '5 minutes' then now() else private.fr_limit.at end returning attempts into tries;
  if tries>12 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Tunggu 5 menit atau hubungi panitia.');end if;
  if nullif(p_data->>'did','') is not null then
   select * into j from public.jamaah_desa where did=p_data->>'did' and kelompok_nama='PW4' and tgl_meninggal is null and status_sambung in ('Tetap','Pindah Sementara');
  else
   select jd.* into j from public.jamaah_desa jd join private.ubnb_absen_id a on a.jamaah_did=jd.did and a.retired_at is null where a.absen_code=p_data->>'code' and (nullif(p_data->>'name','') is null or lower(trim(jd.nama))=lower(trim(p_data->>'name'))) and jd.kelompok_nama='PW4' and jd.tgl_meninggal is null and jd.status_sambung in ('Tetap','Pindah Sementara');
  end if;
  if not found then return jsonb_build_object('ok',false,'error','Identitas tidak ditemukan. Gunakan kode absen atau pilih nama dari daftar UBAID.');end if;
  select * into e from private.fr_event where id=p_event for update;
  select id into mid from private.fr_member where event_id=e.id and did=j.did;
  if mid is null then
   if (e.manual_registration and e.registration_opened_at is null) or e.phase<>'registration' or now()<e.opens_at or now()>=e.closes_at then raise exception 'Pendaftaran belum dibuka atau sudah ditutup';end if;
   insert into private.fr_member(event_id,did,name,family_key,family_name) values(e.id,j.did,j.nama,coalesce('kk:'||j.keluarga_id::text,'person:'||j.did),coalesce(nullif(j.nama_kk,''),j.nama)) returning id into mid;
  end if;
  newtoken:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.fr_session values(encode(extensions.digest(newtoken,'sha256'),'hex'),mid,greatest(e.closes_at,now())+interval '8 hours');
  return jsonb_build_object('ok',true,'token',newtoken,'event',e.id);
 end if;
 if not is_admin then
  select mm.* into m from private.fr_session ss join private.fr_member mm on mm.id=ss.member_id where ss.hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex') and ss.expires_at>now() and mm.event_id=e.id;
  is_board:=p_token=e.board_key;
 end if;
 if p_action not in ('public','state','create_test','create_session') and not is_admin and m.id is null then raise exception 'Silakan masuk kembali';end if;
 if p_action in ('form_teams','start_vote','next','finish','close_test','close_challenge','open_registration','close_registration','save_settings','set_progression') and not is_admin then raise exception 'Hanya panitia yang dapat mengatur permainan';end if;
 if p_action='save_settings' then
  select * into e from private.fr_event where id=p_event for update;
  if e.phase<>'registration' or e.registration_opened_at is not null or exists(select 1 from private.fr_member mm where mm.event_id=e.id) then raise exception 'Pengaturan disimpan sebelum pendaftaran dibuka dan sebelum ada peserta';end if;
  minutes_:=coalesce((p_data->>'registration_minutes')::int,e.registration_minutes);audience_:=coalesce(p_data->>'audience',e.audience);progression_:=coalesce(p_data->>'progression',e.progression);
  if minutes_ not between 1 and 180 or audience_ not in ('public','ubaid') or progression_ not in ('auto','manual') then raise exception 'Pengaturan tidak valid';end if;
  update private.fr_event set registration_minutes=minutes_,audience=audience_,progression=progression_,manual_registration=true where id=e.id;
 elsif p_action='set_progression' then
  select * into e from private.fr_event where id=p_event for update;progression_:=p_data->>'progression';
  if progression_ is null or progression_ not in ('manual','auto') or e.phase='finished' then raise exception 'Mode soal tidak dapat diubah';end if;
  update private.fr_event set progression=progression_,reveal_until=case when progression_='auto' and phase='reveal' and question_no<jsonb_array_length(questions)-1 then now()+make_interval(secs=>reveal_seconds) else null end where id=e.id;
 elsif p_action='form_teams' then
  select * into e from private.fr_event where id=p_event for update;
  if (e.manual_registration and e.registration_opened_at is null) or e.phase<>'registration' or now()<e.closes_at then raise exception 'Bentuk tim setelah pendaftaran tutup';end if;
  select count(*) into ct from private.fr_member where event_id=e.id;
  if ct<3 then raise exception 'Minimal 3 peserta diperlukan';end if;
  for f in select family_key,min(family_name) family_name,count(*) n from private.fr_member where event_id=e.id group by family_key having count(*)>=3 order by random() loop
   idx:=idx+1;insert into private.fr_team(event_id,label) values(e.id,'Tim '||idx||' · '||f.family_name) returning id into tid;
   update private.fr_member set team_id=tid where event_id=e.id and family_key=f.family_key;
  end loop;
  for f in select family_key,count(*) n from private.fr_member where event_id=e.id and team_id is null group by family_key order by random() loop
   small_ids:=array_append(small_ids,f.family_key);n:=n+f.n;
   if n>=3 then
    idx:=idx+1;insert into private.fr_team(event_id,label) values(e.id,'Tim '||idx||' · Keluarga Kompak') returning id into tid;
    update private.fr_member set team_id=tid where event_id=e.id and family_key=any(small_ids);small_ids:='{}';n:=0;
   end if;
  end loop;
  if n>0 then
   select t.id into tid from private.fr_team t join private.fr_member mm on mm.team_id=t.id where t.event_id=e.id group by t.id order by count(*),random() limit 1;
   update private.fr_member set team_id=tid where event_id=e.id and family_key=any(small_ids);
  end if;
  update private.fr_event set phase='ready' where id=e.id;
 elsif p_action='open_registration' then
  select * into e from private.fr_event where id=p_event for update;
  if e.phase<>'registration' or not e.manual_registration or e.registration_opened_at is not null then raise exception 'Pendaftaran sudah dibuka atau tidak dapat dibuka ulang';end if;
  update private.fr_event set registration_opened_at=now(),opens_at=now(),closes_at=now()+make_interval(mins=>e.registration_minutes) where id=e.id;
 elsif p_action='close_registration' then
  select * into e from private.fr_event where id=p_event for update;
  if e.phase<>'registration' or (e.manual_registration and e.registration_opened_at is null) or now()<e.opens_at then raise exception 'Pendaftaran belum dibuka';end if;
  update private.fr_event set closes_at=least(closes_at,now()) where id=e.id;
 elsif p_action='close_test' then
  if e.mode<>'test' or e.phase<>'registration' then raise exception 'Hanya pendaftaran latihan dapat ditutup lebih awal';end if;
  update private.fr_event set closes_at=now() where id=e.id;
 elsif p_action in ('start_vote','vote') then
  raise exception 'Versi baru tidak memakai ketua. Setiap anggota menjawab sendiri';
 elsif p_action='next' then
  select * into e from private.fr_event where id=e.id for update;
  if e.phase not in ('ready','reveal') then raise exception 'Tunggu tahap sebelumnya selesai';end if;
  perform private.fr_advance(e.id,false);
 elsif p_action='close_challenge' then
  select * into e from private.fr_event where id=e.id for update;
  q:=e.questions->e.question_no;
  if e.phase<>'question' or q->>'pacing' is distinct from 'completion' or now()<e.question_at then raise exception 'Tantangan belum berjalan';end if;
  update private.fr_event set deadline=now() where id=e.id;
 elsif p_action='finish' then
  if e.phase<>'reveal' or e.question_no<>jsonb_array_length(e.questions)-1 then raise exception 'Selesaikan seluruh soal sebelum podium';end if;
  update private.fr_event set phase='finished' where id=e.id;
 elsif p_action='suggest' then
  raise exception 'Setiap anggota mengirim jawaban sendiri';
 elsif p_action='game_input' then
  select * into e from private.fr_event where id=e.id for update;
  q:=e.questions->e.question_no;slot_:=(p_data->>'slot')::int;choice_:=(p_data->>'choice')::int;step_:=(q->>'step_ms')::int;
  if m.id is null or m.team_id is null or e.phase<>'question' or now()<e.question_at or (e.deadline is not null and now()>=e.deadline) or coalesce(q->>'kind','quiz')='quiz' or (p_data->>'question_no')::int is distinct from e.question_no then raise exception 'Tantangan belum dibuka atau sudah selesai';end if;
  if q->>'pacing'='completion' then
   if slot_ is null or slot_<0 or slot_>=(q->>'slots')::int then raise exception 'Langkah tidak valid';end if;
   maxchoice_:=case q->>'kind' when 'choices' then 1 else 2 end;
   if choice_ is null or choice_<0 or choice_>maxchoice_ then raise exception 'Pilihan tidak valid';end if;
   request_:=(p_data->>'request_id')::uuid;if request_ is null then raise exception 'ID permintaan diperlukan';end if;
   insert into private.fr_game_run(member_id,question_no,last_at) values(m.id,e.question_no,e.question_at) on conflict do nothing;
   select * into run_ from private.fr_game_run where member_id=m.id and question_no=e.question_no for update;
   if exists(select 1 from private.fr_game_attempt where member_id=m.id and question_no=e.question_no and request_id=request_) or run_.completed_at is not null or slot_<>run_.position then
    return jsonb_build_object('ok',true,'game',private.fr_game_snapshot(m.id,e.question_no),'duplicate',true);
   end if;
   points_:=private.fr_game_points(q,slot_,choice_);
   insert into private.fr_game_attempt(member_id,question_no,request_id,slot,choice,correct) values(m.id,e.question_no,request_,slot_,choice_,points_>0);
   update private.fr_game_run set attempts=attempts+1 where member_id=m.id and question_no=e.question_no;
   if points_>0 then
    insert into private.fr_game_action(member_id,question_no,slot,choice,points,latency_ms) values(m.id,e.question_no,slot_,choice_,1,least(10000,greatest(0,extract(epoch from(now()-run_.last_at))*1000))::int) on conflict do nothing;
    update private.fr_game_run set position=position+1,last_at=now(),completed_at=case when position+1=(q->>'slots')::int then now() else null end,elapsed_ms=least(86400000,greatest(0,extract(epoch from(now()-e.question_at))*1000))::int where member_id=m.id and question_no=e.question_no;
   end if;
   feedback_:=case when points_>0 then case when q->>'kind'='choices' then q->'steps'->slot_->>'lesson' else 'Perawatan tepat! Pohon bertambah besar.' end else case when q->>'kind'='choices' then 'Renungkan lagi. Pilih sikap yang saling mendukung.' else 'Belum tepat. Pohon tetap sehat; silakan coba lagi.' end end;
   return jsonb_build_object('ok',true,'correct',points_>0,'feedback',feedback_,'game',private.fr_game_snapshot(m.id,e.question_no));
  end if;
  if step_ is null or step_<500 or slot_ is null or slot_<0 or slot_>=(q->>'slots')::int then raise exception 'Langkah tidak valid';end if;
  elapsed_:=extract(epoch from(now()-e.question_at))*1000-slot_*step_;
  if elapsed_<0 or elapsed_>=step_+350 then return jsonb_build_object('ok',true,'stale',true);end if;
  maxchoice_:=case q->>'kind' when 'mole' then 8 when 'choices' then 1 else 2 end;
  if choice_ is null or choice_<0 or choice_>maxchoice_ then raise exception 'Pilihan tidak valid';end if;
  points_:=private.fr_game_points(q,slot_,choice_);
  insert into private.fr_game_action(member_id,question_no,slot,choice,points,latency_ms) values(m.id,e.question_no,slot_,choice_,points_,least(step_,elapsed_)::int) on conflict do nothing;
  return jsonb_build_object('ok',true,'slot',slot_,'game',(select jsonb_build_object('points',greatest(sum(a.points),0),'attempted',count(*),'actions',jsonb_agg(jsonb_build_object('slot',a.slot,'choice',a.choice,'points',a.points,'latency_ms',a.latency_ms) order by a.slot)) from private.fr_game_action a where a.member_id=m.id and a.question_no=e.question_no));
 elsif p_action='answer' then
  select * into e from private.fr_event where id=e.id for update;
  q:=e.questions->e.question_no;answer_:=(p_data->>'answer')::int;
  if coalesce(q->>'kind','quiz')<>'quiz' or m.id is null or e.phase<>'question' or now()>=e.deadline or now()<e.question_at+make_interval(secs=>coalesce((q->>'memory')::int,0)) or (p_data->>'question_no')::int is distinct from e.question_no or answer_ is null or answer_ not between 0 and 3 then raise exception 'Soal belum dibuka atau waktu menjawab sudah habis';end if;
  insert into private.fr_response(member_id,question_no,answer,latency_ms) values(m.id,e.question_no,answer_,greatest(0,least(10000,floor(extract(epoch from(now()-e.question_at-make_interval(secs=>coalesce((q->>'memory')::int,0))))*1000)::int))) on conflict do nothing;

 end if;
 perform private.fr_tick(e.id);
 select * into e from private.fr_event where id=e.id;
 if m.id is not null then select * into m from private.fr_member where id=m.id;end if;
 res:=jsonb_build_object('ok',true,'server_now',now(),'id',e.id,'title',e.title,'mode',e.mode,'audience',e.audience,'progression',e.progression,'registration_minutes',e.registration_minutes,'session_code',e.session_code,'reveal_until',e.reveal_until,'manual_registration',e.manual_registration,'registration_opened_at',e.registration_opened_at,'phase',e.phase,'opens_at',e.opens_at,'closes_at',e.closes_at,'vote_until',e.vote_until,'question_no',e.question_no,'deadline',e.deadline,'question_at',e.question_at,'total_questions',jsonb_array_length(e.questions),'scoring','individual-average','registered',(select count(*) from private.fr_member where event_id=e.id));
 if is_admin then res:=res||jsonb_build_object('admin',true,'board_key',e.board_key);end if;
 if not is_admin and not is_board and m.id is null then return res;end if;
 select coalesce(jsonb_agg(x order by (x->>'rank')::int),'[]') into lb from (
  select jsonb_build_object('rank',row_number() over(order by coalesce(avg(z.correct_ratio),0) desc,coalesce(avg(z.mean_time_ms),10000),tt.id),'id',tt.id,'label',tt.label,'accuracy',round(coalesce(avg(z.correct_ratio),0)*100,4),'avg_time_ms',round(coalesce(avg(z.mean_time_ms),10000),2),'completed',count(z.question_no),'members',(select count(*) from private.fr_member mm where mm.team_id=tt.id)) x
  from private.fr_team tt left join private.fr_team_result z on z.team_id=tt.id where tt.event_id=e.id group by tt.id
 ) scores;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'label',t.label,'members',(select coalesce(jsonb_agg(jsonb_build_object('id',mm.id,'name',mm.name,'family',mm.family_name) order by mm.name),'[]') from private.fr_member mm where mm.team_id=t.id)) order by t.label),'[]') into teams_ from private.fr_team t where t.event_id=e.id;
 res:=res||jsonb_build_object('leaderboard',lb,'teams',teams_);
 res:=res||jsonb_build_object('progress',(select coalesce(jsonb_agg(jsonb_build_object('id',tt.id,'label',tt.label,'members',(select count(*) from private.fr_member mm where mm.team_id=tt.id),'answered',(select count(*) from private.fr_response rr join private.fr_member mm on mm.id=rr.member_id where mm.team_id=tt.id and rr.question_no=e.question_no)) order by tt.label),'[]') from private.fr_team tt where tt.event_id=e.id),'answered',(select count(*) from private.fr_response rr join private.fr_member mm on mm.id=rr.member_id where mm.event_id=e.id and rr.question_no=e.question_no));
 if is_admin or is_board then res:=res||jsonb_build_object('roster',(select coalesce(jsonb_agg(jsonb_build_object('name',name,'family',family_name) order by joined_at),'[]') from private.fr_member where event_id=e.id));end if;
 if m.id is not null then
  res:=res||jsonb_build_object('me',jsonb_build_object('id',m.id,'name',m.name,'family',m.family_name,'team_id',m.team_id,'is_guest',m.is_guest,'family_code',(select gf.code from private.fr_guest_family gf where gf.id=m.guest_family_id),'gender',coalesce(m.guest_gender,(select case when lower(jd.jenis_kelamin::text) in ('p','perempuan','female','wanita') then 'female' when lower(jd.jenis_kelamin::text) in ('l','laki-laki','male','laki laki','pria') then 'male' else null end from public.jamaah_desa jd where jd.did=m.did))),'my_answer',(select answer from private.fr_response where member_id=m.id and question_no=e.question_no),'my_time_ms',(select latency_ms from private.fr_response where member_id=m.id and question_no=e.question_no),'my_team_progress',(select coalesce(jsonb_agg(jsonb_build_object('name',mm.name,'answered',rr.member_id is not null)),'[]') from private.fr_member mm left join private.fr_response rr on rr.member_id=mm.id and rr.question_no=e.question_no where mm.team_id=m.team_id));
 end if;

 if e.question_no>=0 and coalesce(e.questions->e.question_no->>'kind','quiz')<>'quiz' then
  res:=res||jsonb_build_object('answered',(select count(distinct a.member_id) from private.fr_game_action a join private.fr_member mm on mm.id=a.member_id where mm.event_id=e.id and a.question_no=e.question_no),'progress',(select coalesce(jsonb_agg(jsonb_build_object('id',tt.id,'label',tt.label,'members',(select count(*) from private.fr_member mm where mm.team_id=tt.id),'answered',(select count(distinct a.member_id) from private.fr_game_action a join private.fr_member mm on mm.id=a.member_id where mm.team_id=tt.id and a.question_no=e.question_no)) order by tt.label),'[]') from private.fr_team tt where tt.event_id=e.id));
 end if;
 if e.question_no>=0 and e.questions->e.question_no->>'pacing'='completion' then
  res:=res||jsonb_build_object('answered',(select count(*) from private.fr_game_run r join private.fr_member mm on mm.id=r.member_id where mm.event_id=e.id and r.question_no=e.question_no and r.completed_at is not null),'progress',(select coalesce(jsonb_agg(jsonb_build_object('id',tt.id,'label',tt.label,'members',(select count(*) from private.fr_member mm where mm.team_id=tt.id),'answered',(select count(*) from private.fr_game_run r join private.fr_member mm on mm.id=r.member_id where mm.team_id=tt.id and r.question_no=e.question_no and r.completed_at is not null)) order by tt.label),'[]') from private.fr_team tt where tt.event_id=e.id));
 end if;
 if e.question_no>=0 then
  q:=e.questions->e.question_no;
  if e.phase='question' then
   q:=q-'correct'-'explanation';
   if coalesce((q->>'memory')::int,0)>0 and now()>=e.question_at+make_interval(secs=>(q->>'memory')::int) then q:=q-'visual';end if;
   if coalesce(q->>'kind','quiz')='quiz' and now()<e.question_at+make_interval(secs=>coalesce((q->>'memory')::int,0)) then q:=q-'prompt'-'options';end if;
  end if;
  if e.phase='question' and q->>'kind'='choices' then q:=jsonb_set(q,'{steps}',(select jsonb_agg(v-'correct'-'lesson') from jsonb_array_elements(q->'steps') v));end if;
  res:=res||jsonb_build_object('question',q);
  if m.id is not null and coalesce(q->>'kind','quiz')<>'quiz' then
   if q->>'pacing'='completion' then res:=res||jsonb_build_object('my_game',private.fr_game_snapshot(m.id,e.question_no));else
   res:=res||jsonb_build_object('my_game',(select jsonb_build_object('points',coalesce(greatest(sum(a.points),0),0),'attempted',count(*),'actions',coalesce(jsonb_agg(jsonb_build_object('slot',a.slot,'choice',a.choice,'points',a.points,'latency_ms',a.latency_ms) order by a.slot),'[]')) from private.fr_game_action a where a.member_id=m.id and a.question_no=e.question_no));
   end if;
  end if;
 end if;
 return res;
end $function$;
