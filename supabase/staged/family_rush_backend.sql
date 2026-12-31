-- FAMILY RUSH: isolated game state, server-authoritative clocks and scoring.
create table private.fr_event(id uuid primary key default gen_random_uuid(), title text not null, mode text not null check(mode in ('live','test')), opens_at timestamptz not null, closes_at timestamptz not null, phase text not null default 'registration', vote_until timestamptz, question_no int not null default -1, question_at timestamptz, deadline timestamptz, questions jsonb not null, board_key text not null default encode(extensions.gen_random_bytes(24),'hex'), created_by text not null, created_at timestamptz not null default now());
create unique index fr_one_live on private.fr_event(mode) where mode='live';
create table private.fr_team(id uuid primary key default gen_random_uuid(), event_id uuid not null references private.fr_event(id), label text not null, captain uuid);
create table private.fr_member(id uuid primary key default gen_random_uuid(),event_id uuid not null references private.fr_event(id),did text not null, name text not null,family_key text not null,family_name text not null,team_id uuid references private.fr_team(id),joined_at timestamptz not null default now(),unique(event_id,did));
create index fr_member_team on private.fr_member(team_id);
create table private.fr_session(hash text primary key,member_id uuid not null references private.fr_member(id),expires_at timestamptz not null);
create table private.fr_vote(member_id uuid primary key references private.fr_member(id),candidate uuid not null references private.fr_member(id));
create table private.fr_suggestion(member_id uuid not null references private.fr_member(id),question_no int not null,answer int not null check(answer between 0 and 3),primary key(member_id,question_no));
create table private.fr_answer(team_id uuid not null references private.fr_team(id),question_no int not null,answer int not null check(answer between 0 and 3),at timestamptz not null default now(),points int not null default 0,correct boolean not null default false,latency_ms bigint not null default 0,primary key(team_id,question_no));
create table private.fr_limit(bucket text primary key,at timestamptz not null default now(),attempts int not null default 1);
alter table private.fr_event enable row level security;
alter table private.fr_team enable row level security;
alter table private.fr_member enable row level security;
alter table private.fr_session enable row level security;
alter table private.fr_vote enable row level security;
alter table private.fr_suggestion enable row level security;
alter table private.fr_answer enable row level security;
alter table private.fr_limit enable row level security;
revoke all on private.fr_event,private.fr_team,private.fr_member,private.fr_session,private.fr_vote,private.fr_suggestion,private.fr_answer,private.fr_limit from public,anon,authenticated;

create or replace function private.fr_tick(eid uuid) returns void language plpgsql security definer set search_path='' as $$
declare e private.fr_event%rowtype;t record;q jsonb; c uuid;
begin
 select * into e from private.fr_event where id=eid;
 if e.phase='voting' and now()>=e.vote_until then
  select * into e from private.fr_event where id=eid for update;
  if e.phase='voting' then
   for t in select id from private.fr_team where event_id=eid loop
    select m.id into c from private.fr_member m left join private.fr_vote v on v.candidate=m.id join private.fr_member voter on voter.id=coalesce(v.member_id,m.id) where m.team_id=t.id and voter.team_id=t.id group by m.id order by count(v.member_id) desc,random() limit 1;
    update private.fr_team set captain=c where id=t.id;
   end loop;
   update private.fr_event set phase='ready' where id=eid;
  end if;
 elsif e.phase='question' and now()>=e.deadline then
  select * into e from private.fr_event where id=eid for update;
  if e.phase='question' then
   q:=e.questions->e.question_no;
   update private.fr_answer a set correct=a.answer=(q->>'correct')::int,points=case when a.answer=(q->>'correct')::int then (q->>'points')::int+greatest(0,least(20,floor(20*(extract(epoch from (e.deadline-a.at))/20))))::int else 0 end from private.fr_team team_ where team_.id=a.team_id and team_.event_id=eid and a.question_no=e.question_no;
   update private.fr_event set phase='reveal' where id=eid;
  end if;
 end if;
end $$;
revoke all on function private.fr_tick(uuid) from public,anon,authenticated;

create or replace function private.fr_dispatch(p_action text,p_event uuid,p_token text,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e private.fr_event%rowtype;m private.fr_member%rowtype;j public.jamaah_desa%rowtype;s private.dk_attendance_session%rowtype;is_admin boolean:=false;is_board boolean:=false;mid uuid;tid uuid;newtoken text;b text;tries int;f record;small_ids text[]:='{}';n int:=0;idx int:=0;ct int;q jsonb;res jsonb;answer_ int;teams_ jsonb;me_ jsonb;lb jsonb;members_ jsonb;questions_ jsonb;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'Permintaan tidak valid';end if;
 select * into s from private.dk_attendance_session where token=p_token and expires_at>now() and role in ('pemilik','pengurus_desa','pengurus_kelompok') and (kelompok_scope is null or kelompok_scope='PW4');
 is_admin:=found;
 if p_action='admin_events' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  return jsonb_build_object('ok',true,'events',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'mode',mode,'phase',phase,'opens_at',opens_at,'closes_at',closes_at) order by created_at desc),'[]') from private.fr_event));
 end if;
 if p_action='create_test' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  select questions into questions_ from private.fr_event where mode='live';
  insert into private.fr_event(title,mode,opens_at,closes_at,questions,created_by) values('Latihan FAMILY RUSH','test',now(),now()+interval '10 minutes',questions_,s.username) returning id into p_event;
 end if;
 select * into e from private.fr_event where id=p_event;
 if not found then raise exception 'Acara tidak ditemukan';end if;
 if p_action='join' then
  -- Per-name throttling avoids blocking a shared mosque Wi-Fi network.
  b:='fr:'||e.id||':'||lower(trim(coalesce(p_data->>'name','')));
  insert into private.fr_limit(bucket) values(b) on conflict(bucket) do update set attempts=case when private.fr_limit.at<now()-interval '5 minutes' then 1 else private.fr_limit.attempts+1 end,at=case when private.fr_limit.at<now()-interval '5 minutes' then now() else private.fr_limit.at end returning attempts into tries;
  if tries>12 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Tunggu 5 menit atau hubungi panitia.');end if;
  select jd.* into j from public.jamaah_desa jd join private.ubnb_absen_id a on a.jamaah_did=jd.did and a.retired_at is null where lower(trim(jd.nama))=lower(trim(p_data->>'name')) and a.absen_code=p_data->>'code' and jd.kelompok_nama='PW4' and jd.tgl_meninggal is null and jd.status_sambung in ('Tetap','Pindah Sementara');
  if not found then return jsonb_build_object('ok',false,'error','Nama lengkap atau kode absen pribadi tidak cocok. Hubungi panitia.');end if;
  select * into e from private.fr_event where id=p_event for update;
  select id into mid from private.fr_member where event_id=e.id and did=j.did;
  if mid is null then
   if e.phase<>'registration' or now()<e.opens_at or now()>=e.closes_at then raise exception 'Pendaftaran belum dibuka atau sudah ditutup';end if;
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
 if p_action not in ('public','state','create_test') and not is_admin and m.id is null then raise exception 'Silakan masuk kembali';end if;
 if p_action in ('form_teams','start_vote','next','finish','close_test') and not is_admin then raise exception 'Hanya panitia yang dapat mengatur permainan';end if;
 if p_action='form_teams' then
  select * into e from private.fr_event where id=p_event for update;
  if e.phase<>'registration' or now()<e.closes_at then raise exception 'Bentuk tim setelah pendaftaran tutup';end if;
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
  update private.fr_event set phase='teams' where id=e.id;
 elsif p_action='close_test' then
  if e.mode<>'test' or e.phase<>'registration' then raise exception 'Hanya pendaftaran latihan dapat ditutup lebih awal';end if;
  update private.fr_event set closes_at=now() where id=e.id;
 elsif p_action='start_vote' then
  select * into e from private.fr_event where id=e.id for update;
  if e.phase<>'teams' then raise exception 'Tim belum siap';end if;
  update private.fr_event set phase='voting',vote_until=now()+interval '30 seconds' where id=e.id;
 elsif p_action='vote' then
  select * into e from private.fr_event where id=e.id for update;
  if e.phase<>'voting' or now()>=e.vote_until then raise exception 'Pemilihan telah ditutup';end if;
  if not exists(select 1 from private.fr_member where id=(p_data->>'candidate')::uuid and team_id=m.team_id) then raise exception 'Pilih anggota tim sendiri';end if;
  insert into private.fr_vote values(m.id,(p_data->>'candidate')::uuid) on conflict(member_id) do update set candidate=excluded.candidate;
 elsif p_action='next' then
  select * into e from private.fr_event where id=e.id for update;
  if e.phase not in ('ready','reveal') then raise exception 'Tunggu tahap sebelumnya selesai';end if;
  idx:=e.question_no+1;
  if idx>=jsonb_array_length(e.questions) then update private.fr_event set phase='finished' where id=e.id;
  else
   q:=e.questions->idx;
   update private.fr_event set phase='question',question_no=idx,question_at=now(),deadline=now()+make_interval(secs=>20+coalesce((q->>'memory')::int,0)) where id=e.id;
  end if;
 elsif p_action='finish' then
  if e.phase<>'reveal' or e.question_no<>jsonb_array_length(e.questions)-1 then raise exception 'Selesaikan seluruh soal sebelum podium';end if;
  update private.fr_event set phase='finished' where id=e.id;
 elsif p_action in ('suggest','answer') then
  select * into e from private.fr_event where id=e.id for update;
  q:=e.questions->e.question_no;answer_:=(p_data->>'answer')::int;
  if e.phase<>'question' or now()>=e.deadline or now()<e.question_at+make_interval(secs=>coalesce((q->>'memory')::int,0)) or (p_data->>'question_no')::int is distinct from e.question_no or answer_ not between 0 and 3 then raise exception 'Soal belum dibuka atau waktu menjawab sudah habis';end if;
  if p_action='suggest' then insert into private.fr_suggestion values(m.id,e.question_no,answer_) on conflict(member_id,question_no) do update set answer=excluded.answer;
  else
   if not exists(select 1 from private.fr_team where id=m.team_id and captain=m.id) then raise exception 'Hanya ketua tim yang mengirim jawaban resmi';end if;
   insert into private.fr_answer(team_id,question_no,answer,latency_ms) values(m.team_id,e.question_no,answer_,floor(extract(epoch from(now()-e.question_at-make_interval(secs=>coalesce((q->>'memory')::int,0))))*1000)) on conflict do nothing;
  end if;
 end if;
 perform private.fr_tick(e.id);
 select * into e from private.fr_event where id=e.id;
 if m.id is not null then select * into m from private.fr_member where id=m.id;end if;
 res:=jsonb_build_object('ok',true,'server_now',now(),'id',e.id,'title',e.title,'mode',e.mode,'phase',e.phase,'opens_at',e.opens_at,'closes_at',e.closes_at,'vote_until',e.vote_until,'question_no',e.question_no,'deadline',e.deadline,'question_at',e.question_at,'total_questions',jsonb_array_length(e.questions),'registered',(select count(*) from private.fr_member where event_id=e.id));
 if is_admin then res:=res||jsonb_build_object('admin',true,'board_key',e.board_key);end if;
 if not is_admin and not is_board and m.id is null then return res;end if;
 select coalesce(jsonb_agg(x order by (x->>'rank')::int),'[]') into lb from (
  select jsonb_build_object('rank',row_number() over(order by coalesce(sum(a.points),0) desc,count(*) filter(where a.correct) desc,coalesce(sum(a.latency_ms),0),t.id),'id',t.id,'label',t.label,'points',coalesce(sum(a.points),0),'correct',count(*) filter(where a.correct),'captain',(select name from private.fr_member where id=t.captain),'members',(select count(*) from private.fr_member where team_id=t.id)) x from private.fr_team t left join private.fr_answer a on a.team_id=t.id where t.event_id=e.id group by t.id
 ) scores;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'label',t.label,'captain',t.captain,'members',(select coalesce(jsonb_agg(jsonb_build_object('id',mm.id,'name',mm.name,'family',mm.family_name) order by mm.name),'[]') from private.fr_member mm where mm.team_id=t.id)) order by t.label),'[]') into teams_ from private.fr_team t where t.event_id=e.id;
 res:=res||jsonb_build_object('leaderboard',lb,'teams',teams_);
 if m.id is not null then
  res:=res||jsonb_build_object('me',jsonb_build_object('id',m.id,'name',m.name,'family',m.family_name,'team_id',m.team_id),'vote',(select candidate from private.fr_vote where member_id=m.id),'my_suggestion',(select answer from private.fr_suggestion where member_id=m.id and question_no=e.question_no),'team_answer',(select answer from private.fr_answer where team_id=m.team_id and question_no=e.question_no),'suggestions',(select coalesce(jsonb_agg(jsonb_build_object('member_id',mm.id,'name',mm.name,'answer',sg.answer)),'[]') from private.fr_member mm join private.fr_suggestion sg on sg.member_id=mm.id and sg.question_no=e.question_no where mm.team_id=m.team_id));
 end if;
 if e.question_no>=0 then
  q:=e.questions->e.question_no;
  if e.phase='question' then
   q:=q-'correct'-'explanation';
   if coalesce((q->>'memory')::int,0)>0 and now()>=e.question_at+make_interval(secs=>(q->>'memory')::int) then q:=q-'visual';end if;
   if now()<e.question_at+make_interval(secs=>coalesce((q->>'memory')::int,0)) then q:=q-'prompt'-'options';end if;
  end if;
  res:=res||jsonb_build_object('question',q);
 end if;
 return res;
end $$;
revoke all on function private.fr_dispatch(text,uuid,text,jsonb) from public;
grant usage on schema private to anon,authenticated;
grant execute on function private.fr_dispatch(text,uuid,text,jsonb) to anon,authenticated;
create or replace function public.family_rush(p_action text,p_event uuid default null,p_token text default '',p_data jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select private.fr_dispatch(p_action,p_event,p_token,p_data)$$;
revoke all on function public.family_rush(text,uuid,text,jsonb) from public;
grant execute on function public.family_rush(text,uuid,text,jsonb) to anon,authenticated;
