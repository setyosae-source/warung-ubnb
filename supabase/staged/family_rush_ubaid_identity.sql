create table private.fr_owner(did text primary key references public.jamaah_desa(did));
insert into private.fr_owner(did) select did from public.jamaah_desa where did='4075' and nama='R Dwi Setyo Nugroho';
create table private.fr_admin_session(hash text primary key,did text not null references private.fr_owner(did),entry_hash text not null,expires_at timestamptz not null);
alter table private.fr_owner enable row level security;
alter table private.fr_admin_session enable row level security;
revoke all on private.fr_owner,private.fr_admin_session from public,anon,authenticated;
create or replace function private.fr_identity(action_ text,query_ text,data_ jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare people_ jsonb;did_ text;hash_ text;tok text;expiry timestamptz;
begin
 if action_='owner_login' then
  hash_:=encode(extensions.digest(coalesce(data_->>'entry',''),'sha256'),'hex');
  select e.did,e.expires_at into did_,expiry from private.ppg_online_entry e join private.fr_owner o on o.did=e.did join private.ubnb_login_lock l on l.did=e.did where e.token_hash=hash_ and e.verified and e.expires_at>now() and l.method is not null and e.lock_updated_at=l.updated_at;
  if not found then raise exception 'Akses panitia hanya untuk Setyo Nugroho dengan kunci login UBAID terverifikasi';end if;
  tok:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.fr_admin_session values(encode(extensions.digest(tok,'sha256'),'hex'),did_,hash_,expiry);
  return jsonb_build_object('ok',true,'token',tok,'expires_at',expiry);
 end if;
 if action_ not in ('lookup','lookup_owner') then raise exception 'Tindakan tidak tersedia';end if;
 if length(trim(coalesce(query_,''))) not between 2 and 100 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into people_ from (
  select j.did,j.nama,j.kelompok_nama as kelompok,coalesce(nullif(j.nama_kk,''),j.nama) as keluarga
  from public.jamaah_desa j
  where j.kelompok_nama='PW4' and j.tgl_meninggal is null and j.status_sambung in ('Tetap','Pindah Sementara')
   and (action_<>'lookup_owner' or exists(select 1 from private.fr_owner o where o.did=j.did))
   and (case when trim(query_)~'^[0-9]{4}$' then exists(select 1 from private.ubnb_absen_id a where a.jamaah_did=j.did and a.retired_at is null and a.absen_code=trim(query_)) else strpos(lower(j.nama),lower(trim(query_)))>0 end)
  order by j.nama limit 20
 ) x;
 return jsonb_build_object('ok',true,'people',people_);
end $$;
revoke all on function private.fr_identity(text,text,jsonb) from public;
grant execute on function private.fr_identity(text,text,jsonb) to anon,authenticated;
create or replace function public.family_rush_identity(p_action text,p_query text default '',p_data jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select private.fr_identity(p_action,p_query,p_data)$$;
revoke all on function public.family_rush_identity(text,text,jsonb) from public;
grant execute on function public.family_rush_identity(text,text,jsonb) to anon,authenticated;

CREATE OR REPLACE FUNCTION private.fr_dispatch(p_action text, p_event uuid, p_token text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e private.fr_event%rowtype;m private.fr_member%rowtype;j public.jamaah_desa%rowtype;s private.dk_attendance_session%rowtype;is_admin boolean:=false;is_board boolean:=false;mid uuid;tid uuid;newtoken text;b text;tries int;f record;small_ids text[]:='{}';n int:=0;idx int:=0;ct int;q jsonb;res jsonb;answer_ int;teams_ jsonb;me_ jsonb;lb jsonb;members_ jsonb;questions_ jsonb;
begin
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'Permintaan tidak valid';end if;
 select exists(select 1 from private.fr_admin_session a join private.fr_owner o on o.did=a.did join private.ppg_online_entry pe on pe.token_hash=a.entry_hash and pe.did=a.did join private.ubnb_login_lock l on l.did=a.did where a.hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex') and a.expires_at>now() and pe.expires_at>now() and pe.verified and l.method is not null and l.updated_at=pe.lock_updated_at) into is_admin;
 if p_action='admin_events' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  return jsonb_build_object('ok',true,'events',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'mode',mode,'phase',phase,'opens_at',opens_at,'closes_at',closes_at) order by created_at desc),'[]') from private.fr_event));
 end if;
 if p_action='create_test' then
  if not is_admin then raise exception 'Login panitia diperlukan';end if;
  select questions into questions_ from private.fr_event where mode='live';
  insert into private.fr_event(title,mode,opens_at,closes_at,questions,created_by) values('Latihan FAMILY RUSH','test',now(),now()+interval '10 minutes',questions_,'owner:'||(select did from private.fr_owner limit 1)) returning id into p_event;
 end if;
 select * into e from private.fr_event where id=p_event;
 if not found then raise exception 'Acara tidak ditemukan';end if;
 if p_action='join' then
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
end $function$

