-- Review-only identity. Ordinary sessions deliberately follow Dashboard's name selection.
-- They NEVER unlock private messages, photos, follow-ups, or push enrollment.
create table private.ppg_review_session (
 token_hash text primary key, did text not null, expires_at timestamptz not null,
 created_at timestamptz not null default now()
);
alter table private.ppg_review_session enable row level security;
revoke all on private.ppg_review_session from public,anon,authenticated;
create index ppg_review_session_expiry on private.ppg_review_session(expires_at);

create or replace function private.ppg_review_operational_actor() returns text
language sql stable security definer set search_path='' as $$
 select j.did from private.ppg_review_session s join public.jamaah_desa j on j.did=s.did
 where s.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session',''),'sha256'),'hex')
 and s.expires_at>now() and j.status_sambung='Tetap' and j.tgl_meninggal is null
$$;
revoke all on function private.ppg_review_operational_actor() from public,anon,authenticated;

-- A private RPC always requires a PIN token, with matching identity if an operational header exists.
create or replace function private.ppg_review_actor() returns text
language sql stable security definer set search_path='' as $$
 select j.did from private.ppg_review_pin_session s join public.jamaah_desa j on j.did=s.did
 where s.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-pin',''),'sha256'),'hex')
 and s.expires_at>now() and j.status_sambung='Tetap' and j.tgl_meninggal is null
 and (coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session','')='' or j.did=private.ppg_review_operational_actor())
$$;
revoke all on function private.ppg_review_actor() from public,anon,authenticated;

create or replace function public.ppg_review_names(p_group text,p_query text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if p_group is null or p_group not in ('PW1','PW2','PW3','PW4') or length(trim(coalesce(p_query,''))) not between 2 and 100 then
 return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.nama),'[]') into result from (
 select did,nama,kelompok_nama as "group" from public.jamaah_desa
 where kelompok_nama=p_group and status_sambung='Tetap' and tgl_meninggal is null
 and strpos(lower(nama),lower(trim(p_query)))>0 order by nama limit 40)x;
 return jsonb_build_object('ok',true,'people',result);
end $$;

create or replace function public.ppg_review_login(p_did text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tok text; ident jsonb; j public.jamaah_desa%rowtype; headers jsonb;
begin
 select * into j from public.jamaah_desa where did=p_did and status_sambung='Tetap' and tgl_meninggal is null and kelompok_nama in ('PW1','PW2','PW3','PW4');
 if not found then return jsonb_build_object('ok',false,'error','Nama tidak tersedia');end if;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 delete from private.ppg_review_session where expires_at<now();
 insert into private.ppg_review_session(token_hash,did,expires_at) values(encode(extensions.digest(tok,'sha256'),'hex'),j.did,now()+interval '2 hours');
 headers:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 perform set_config('request.headers',(headers||jsonb_build_object('x-ubnb-ppg-session',tok))::text,true);
 ident:=public.ppg_review_identity();
 perform set_config('request.headers',headers::text,true);
 return jsonb_build_object('ok',true,'token',tok,'expires_at',now()+interval '2 hours','identity',ident);
end $$;

create or replace function public.ppg_review_logout() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 delete from private.ppg_review_session where token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session',''),'sha256'),'hex');
 return jsonb_build_object('ok',true);
end $$;

create or replace function public.ppg_review_unlock(p_pin text,p_confirm text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_review_operational_actor(); h text; tok text; tries int; b text; headers jsonb;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Sesi berakhir. Silakan pilih nama kembali.');end if;
 headers:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 -- Both account and IP throttling; switching devices cannot brute force a six digit PIN.
 for b in select encode(extensions.digest(v,'sha256'),'hex') from unnest(array['ppg-v12-account:'||a,'ppg-v12-ip:'||coalesce(nullif(headers->>'cf-connecting-ip',''),nullif(split_part(headers->>'x-forwarded-for',',',1),''),'unknown')])v loop
 insert into private.ppg_review_pin_limit values(b,now(),1) on conflict(bucket) do update set
 attempts=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then 1 else private.ppg_review_pin_limit.attempts+1 end,
 window_start=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then now() else private.ppg_review_pin_limit.window_start end returning attempts into tries;
 if tries>10 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Coba lagi setelah 15 menit.');end if;
 end loop;
 if p_pin is null or p_pin!~'^[0-9]{6}$' then return jsonb_build_object('ok',false,'error','PIN harus 6 angka');end if;
 perform pg_advisory_xact_lock(hashtextextended('ppg-pin:'||a,0));
 select pin_hash into h from private.ppg_review_pin where did=a;
 if h is null then
 if p_confirm is distinct from p_pin then return jsonb_build_object('ok',false,'error','Konfirmasi PIN tidak sama');end if;
 insert into private.ppg_review_pin(did,pin_hash) values(a,extensions.crypt(p_pin,extensions.gen_salt('bf',10)));
 elsif extensions.crypt(p_pin,h) is distinct from h then return jsonb_build_object('ok',false,'error','PIN tidak sesuai');end if;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 delete from private.ppg_review_pin_session where expires_at<now();
 insert into private.ppg_review_pin_session(token_hash,did,expires_at) values(encode(extensions.digest(tok,'sha256'),'hex'),a,now()+interval '2 hours');
 return jsonb_build_object('ok',true,'token',tok);
end $$;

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
return jsonb_build_object('ok',true,'did',a,'name',nm,'group',ctx->>'group','pin_set',exists(select 1 from private.ppg_review_pin where did=a),'parent',isparent,'family_token',tok,'staff',public.ppg_owner_can_manage(a) or exists(select 1 from private.ppg_review_class_options(a)) or exists(select 1 from unnest(array['DESA','PW1','PW2','PW3','PW4']) g where public.ppg_state_can_access(a,g,false)) or exists(select 1 from public.ubnb_pengurus where did=a and aktif and dapukan in ('BK Desa','BK Kelompok')));
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_staff_monitor(p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); owner_access boolean; scopes text[]; teacher_scopes text[]; outj jsonb; profile jsonb;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
if p_month is null or p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok',false,'error','Bulan tidak valid');end if;
owner_access:=public.ppg_owner_can_manage(a);
select coalesce(array_agg(g),'{}'::text[]) into scopes from unnest(array['PW1','PW2','PW3','PW4']) g where owner_access or public.ppg_state_can_access(a,g,false) or public.ppg_state_can_access(a,'DESA',false) or exists(select 1 from public.ubnb_pengurus p where p.did=a and p.aktif and (p.dapukan='BK Desa' or (p.dapukan='BK Kelompok' and p.kelompok_nama=g)));
select coalesce(array_agg(distinct s.scope),'{}'::text[]) into teacher_scopes from public.ppg_state s where s.owner_did='' and s.scope in ('PW1','PW2','PW3','PW4') and ((s.state_key='ubnb_ppg_v46_teacher_classes' and jsonb_typeof(s.payload->a)='array' and jsonb_array_length(case when jsonb_typeof(s.payload->a)='array' then s.payload->a else '[]'::jsonb end)>0) or (s.state_key='ubnb_ppg_v34_teacher_assign' and coalesce(s.payload->>a,'')<>''));
if cardinality(scopes||teacher_scopes)=0 then return jsonb_build_object('ok',false,'error','Tidak memiliki akses Guru/Pengurus');end if;
select coalesce(jsonb_agg(jsonb_build_object('id',e->>'id','date',e->>'date','className',e->>'className','scope',s.scope,'status',e->>'status','teacherName',e->>'teacherName','students',(select count(*) from jsonb_array_elements(coalesce(e->'students','[]'::jsonb))),'present',(select count(*) from jsonb_array_elements(coalesce(e->'students','[]'::jsonb)) x where lower(x->>'status')='hadir'),'teachers',(select count(*) from jsonb_array_elements(coalesce(e->'teacherAttendance','[]'::jsonb)) x where lower(x->>'status')='hadir')) order by e->>'date' desc,s.scope,e->>'className'),'[]'::jsonb) into outj from public.ppg_state s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end) e where s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and left(e->>'date',7)=p_month and lower(coalesce(e->>'status','')) not in ('deleted','cancelled','dibatalkan','batal') and not exists(select 1 from private.ppg_deleted_session d where d.scope=s.scope and d.session_id=e->>'id') and (s.scope=any(scopes) or (s.scope=any(teacher_scopes) and (e->>'teacherDid'=a or exists(select 1 from jsonb_array_elements(coalesce(e->'teacherAttendance','[]'::jsonb)) t where t->>'did'=a))));
select jsonb_build_object('name',j.nama,'master',owner_access,'teacher',cardinality(teacher_scopes)>0,'monitorScopes',scopes,'teacherScopes',teacher_scopes,'canEdit',false) into profile from public.jamaah_desa j where j.did=a;
return jsonb_build_object('ok',true,'profile',profile,'sessions',outj);
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_staff_detail(p_scope text, p_session text, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); allowed jsonb; v jsonb; own boolean; assigned boolean;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
allowed:=public.ppg_review_staff_monitor(p_month);
if not coalesce((allowed->>'ok')::boolean,false) or not exists(select 1 from jsonb_array_elements(coalesce(allowed->'sessions','[]'::jsonb)) x where x->>'id'=p_session and x->>'scope'=p_scope) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
select e into v from public.ppg_state s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end)e where s.scope=p_scope and s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and e->>'id'=p_session limit 1;
if v is null then return jsonb_build_object('ok',false,'error','Kelas tidak ditemukan');end if;
own:=public.ppg_owner_can_manage(a);
assigned:=exists(select 1 from public.ppg_state s where s.scope=p_scope and s.owner_did='' and ((s.state_key='ubnb_ppg_v46_teacher_classes' and jsonb_typeof(s.payload->a)='array' and jsonb_array_length(case when jsonb_typeof(s.payload->a)='array' then s.payload->a else '[]'::jsonb end)>0) or (s.state_key='ubnb_ppg_v34_teacher_assign' and coalesce(s.payload->>a,'')<>'')));
return jsonb_build_object('ok',true,'session',jsonb_build_object('id',v->>'id','date',v->>'date','className',v->>'className','teacherName',v->>'teacherName','status',v->>'status','generalMaterials',v->'generalMaterials','classLearning',v->'classLearning','students',(select coalesce(jsonb_agg(jsonb_build_object('nama',x->>'nama','status',x->>'status','className',x->>'className')),'[]'::jsonb) from jsonb_array_elements(coalesce(v->'students','[]'::jsonb)) x),'teacherAttendance',(select coalesce(jsonb_agg(jsonb_build_object('nama',x->>'nama','status',x->>'status')),'[]'::jsonb) from jsonb_array_elements(coalesce(v->'teacherAttendance','[]'::jsonb))x)),'eligibleEditor',own or (assigned and (v->>'teacherDid'=a or v->>'startedByDid'=a)),'revision',md5(v::text));
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_staff_edit(p_scope text, p_session text, p_month text, p_revision text, p_reason text, p_date date DEFAULT NULL::date, p_changes jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); accessj jsonb; st public.ppg_state%rowtype; old jsonb; nxt jsonb; students jsonb; ch jsonb; prior jsonb; ord bigint; stamp timestamptz:=clock_timestamp(); diff jsonb:='[]'; newversion bigint; actorname text;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
if p_scope not in ('PW1','PW2','PW3','PW4') then return jsonb_build_object('ok',false,'error','Scope tidak valid');end if;
if length(trim(coalesce(p_reason,''))) not between 3 and 500 then return jsonb_build_object('ok',false,'error','Alasan wajib diisi (3–500 karakter)');end if;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
if not found then return jsonb_build_object('ok',false,'error','Kelas tidak ditemukan');end if;
accessj:=public.ppg_review_staff_detail(p_scope,p_session,p_month);
if not coalesce((accessj->>'ok')::boolean,false) or not coalesce((accessj->>'eligibleEditor')::boolean,false) then return jsonb_build_object('ok',false,'error','Hak edit tidak diberikan');end if;
select e into old from jsonb_array_elements(st.payload) e where e->>'id'=p_session;
if old is null or old->>'status' not in ('active','finished') or md5(old::text) is distinct from p_revision then return jsonb_build_object('ok',false,'error','Kelas berubah atau tidak dapat diedit. Muat ulang detail.');end if;
nxt:=old;
if p_date is not null and p_date::text<>old->>'date' then
if p_date>(now() at time zone 'Asia/Jakarta')::date or p_date<'2020-01-01'::date then return jsonb_build_object('ok',false,'error','Tanggal tidak valid');end if;
if exists(select 1 from jsonb_array_elements(st.payload) e where e->>'id'<>p_session and e->>'date'=p_date::text and e->>'className'=old->>'className' and e->>'teacherDid'=old->>'teacherDid' and e->>'status' in ('active','finished')) then return jsonb_build_object('ok',false,'error','Guru dan kelas yang sama sudah memiliki sesi pada tanggal tujuan');end if;
nxt:=nxt||jsonb_build_object('date',p_date::text,'dateEditedAt',stamp,'dateEditedByDid',a,'dateRevision',coalesce((old->>'dateRevision')::bigint,0)+1);
end if;
if p_changes is not null then
if jsonb_typeof(p_changes)<>'array' then return jsonb_build_object('ok',false,'error','Format absensi tidak valid');end if;
if jsonb_array_length(p_changes)>500 or (select count(distinct x->>'did') from jsonb_array_elements(p_changes)x)<>jsonb_array_length(p_changes) then return jsonb_build_object('ok',false,'error','Daftar absensi tidak valid');end if;
students:=coalesce(old->'students','[]');
for ch in select value from jsonb_array_elements(p_changes) loop
if coalesce(ch->>'status','') not in ('Hadir','Izin','Sakit','Belum Hadir') then return jsonb_build_object('ok',false,'error','Status tidak valid');end if;
select e,o into prior,ord from jsonb_array_elements(students) with ordinality t(e,o) where e->>'did'=ch->>'did' limit 1;
if not found then return jsonb_build_object('ok',false,'error','Siswa tidak ada pada sesi');end if;
if prior->>'status' is distinct from ch->>'status' then
diff:=diff||jsonb_build_array(jsonb_build_object('did',ch->>'did','before',prior->>'status','after',ch->>'status'));
students:=jsonb_set(students,array[(ord-1)::text],prior||jsonb_build_object('status',ch->>'status','attendanceCorrectedAt',stamp,'attendanceCorrectedBy',a));
end if;
end loop;
if jsonb_array_length(diff)>0 then nxt:=nxt||jsonb_build_object('students',students,'attendanceCorrectionRevision',coalesce((old->>'attendanceCorrectionRevision')::bigint,0)+1,'attendanceCorrectedAt',stamp);end if;
end if;
if nxt=old then return jsonb_build_object('ok',false,'error','Tidak ada perubahan');end if;
select nama into actorname from public.jamaah_desa where did=a;
newversion:=greatest(coalesce((old->>'_version')::bigint,0),coalesce((select version from public.ppg_class_session where session_id=p_session and scope=p_scope),0))+1;
nxt:=nxt||jsonb_build_object('_version',newversion,'_updatedAt',stamp,'_updatedBy',a,'dateEditedBy',actorname);
update public.ppg_state set payload=(select jsonb_agg(case when e->>'id'=p_session then nxt else e end order by o) from jsonb_array_elements(st.payload) with ordinality t(e,o)),updated_by=a,updated_at=stamp where id=st.id;
update public.ppg_class_session set payload=nxt,session_date=(nxt->>'date')::date,version=newversion,updated_by=a,updated_at=stamp where session_id=p_session and scope=p_scope;
insert into private.ppg_review_edit_log(scope,session_id,actor_did,reason,before_payload,after_payload) values(p_scope,p_session,a,trim(p_reason),old,nxt);
if jsonb_array_length(diff)>0 then insert into private.ppg_attendance_correction(scope,session_id,actor_did,actor_name,reason,before_students,after_students,changes) values(p_scope,p_session,a,actorname,trim(p_reason),old->'students',nxt->'students',diff);end if;
return jsonb_build_object('ok',true,'date',nxt->>'date','revision',md5(nxt::text));
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_edit_roster(p_scope text, p_session text, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb; rows jsonb;
begin
d:=public.ppg_review_staff_detail(p_scope,p_session,p_month);
if not coalesce((d->>'ok')::boolean,false) or not coalesce((d->>'eligibleEditor')::boolean,false) then return jsonb_build_object('ok',false,'error','Hak edit tidak diberikan');end if;
select coalesce(jsonb_agg(jsonb_build_object('did',x->>'did','nama',x->>'nama','status',x->>'status')),'[]') into rows from public.ppg_state s cross join lateral jsonb_array_elements(s.payload)e cross join lateral jsonb_array_elements(coalesce(e->'students','[]')) x where s.scope=p_scope and s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and e->>'id'=p_session;
return jsonb_build_object('ok',true,'students',rows,'revision',d->>'revision','date',d->'session'->>'date');
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_open_class(p_scope text DEFAULT NULL::text, p_class text DEFAULT NULL::text, p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); nm text; st public.ppg_state%rowtype; roster jsonb; v jsonb; sid text; stamp timestamptz:=clock_timestamp(); opts jsonb;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select coalesce(jsonb_agg(to_jsonb(o) order by o.scope,o.cls),'[]') into opts from private.ppg_review_class_options(a)o;
if p_scope is null then return jsonb_build_object('ok',true,'options',opts);end if;
if not exists(select 1 from private.ppg_review_class_options(a)o where o.scope=p_scope and o.cls=p_class) then return jsonb_build_object('ok',false,'error','Penugasan kelas tidak ditemukan');end if;
if p_date is null or p_date>(now() at time zone 'Asia/Jakarta')::date or p_date<'2020-01-01'::date then return jsonb_build_object('ok',false,'error','Tanggal tidak valid');end if;
insert into public.ppg_state(scope,owner_did,state_key,payload,updated_by,updated_at) values(p_scope,'','ubnb_ppg_v37_classes','[]',a,stamp) on conflict(scope,owner_did,state_key) do nothing;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
if exists(select 1 from jsonb_array_elements(st.payload)e where e->>'date'=p_date::text and e->>'teacherDid'=a and e->>'status' in ('active','finished') and (e->>'className'=p_class or exists(select 1 from jsonb_array_elements(coalesce(e->'classLearning','[]')) x where x->>'className'=p_class))) then return jsonb_build_object('ok',false,'error','Kelas sudah ada untuk guru dan tanggal ini');end if;
select coalesce(jsonb_agg(r||jsonb_build_object('status','Belum Hadir','className',p_class) order by r->>'nama'),'[]') into roster from (
select jsonb_build_object('did',j.did,'nama',j.nama,'kelas',coalesce(d.payload->>j.did,j.kelas_kbm,j.kelas_usia),'kind','jamaah','kelompok_nama',j.kelompok_nama) r from public.jamaah_desa j left join public.ppg_state d on d.scope=p_scope and d.owner_did='' and d.state_key='ubnb_ppg_v33_class_drafts' where j.kelompok_nama=p_scope and j.status_sambung='Tetap' and j.status_nikah='Belum Menikah' and j.tgl_meninggal is null
union all select jsonb_build_object('did',x->>'id','nama',x->>'nama','kelas',x->>'kelas','kind','simpatisan','kelompok_nama',p_scope) from public.ppg_state s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end)x where s.scope=p_scope and s.owner_did='' and s.state_key='ubnb_ppg_v38_simpatisan' and x->>'id' like 'SYM-%') z where case r->>'kelas' when 'Kelas A' then 'Cabe Rawit Tahap A' when 'Kelas B' then 'Cabe Rawit Tahap B' when 'Kelas C' then 'Cabe Rawit Tahap C' else r->>'kelas' end=p_class or (p_class='Remaja & Dewasa' and r->>'kelas' in ('Remaja','Dewasa'));
if jsonb_array_length(roster)=0 then return jsonb_build_object('ok',false,'error','Daftar siswa kosong; periksa penetapan jenjang');end if;
select nama into nm from public.jamaah_desa where did=a;
sid:=gen_random_uuid()::text;
v:=jsonb_build_object('id',sid,'scope',p_scope,'className',p_class,'date',p_date::text,'teacherDid',a,'teacherName',nm,'startedByDid',a,'startedBy',nm,'startedAt',stamp,'status','active','multiClass',false,'students',roster,'teacherAttendance',jsonb_build_array(jsonb_build_object('did',a,'nama',nm,'status','Hadir','at',stamp,'source','review')),'generalMaterials','[]'::jsonb,'studentMaterials','{}'::jsonb,'studentNotes','{}'::jsonb,'_version',1,'_updatedAt',stamp,'_updatedBy',a);
update public.ppg_state set payload=st.payload||jsonb_build_array(v),updated_at=stamp,updated_by=a where id=st.id;
insert into public.ppg_class_session(session_id,scope,session_date,class_name,teacher_did,teacher_name,status,payload,version,started_at,created_by,updated_by) values(sid,p_scope,p_date,p_class,a,nm,'active',v,1,stamp,a,a);
insert into private.ppg_review_edit_log(scope,session_id,actor_did,reason,before_payload,after_payload) values(p_scope,sid,a,'Buka kelas','{}',v);
return jsonb_build_object('ok',true,'id',sid,'date',p_date);
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_learning(p_scope text, p_session text, p_month text, p_revision text DEFAULT NULL::text, p_general text DEFAULT NULL::text, p_individual jsonb DEFAULT NULL::jsonb, p_finish boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); d jsonb; st public.ppg_state%rowtype; old jsonb; nxt jsonb; rows jsonb; ch jsonb; did text; notes jsonb; materials jsonb; stamp timestamptz:=clock_timestamp(); ver bigint;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
d:=public.ppg_review_staff_detail(p_scope,p_session,p_month);
if not coalesce((d->>'ok')::boolean,false) or not coalesce((d->>'eligibleEditor')::boolean,false) then return jsonb_build_object('ok',false,'error','Hak edit tidak diberikan');end if;
select e into old from jsonb_array_elements(st.payload)e where e->>'id'=p_session;
if old is null or old->>'status'<>'active' then return jsonb_build_object('ok',false,'error','Kelas tidak aktif');end if;
if p_revision is null then
select coalesce(jsonb_agg(jsonb_build_object('did',x->>'did','nama',x->>'nama','status',x->>'status','note',old->'studentNotes'->>(x->>'did'),'materials',old->'studentMaterials'->(x->>'did'))),'[]') into rows from jsonb_array_elements(coalesce(old->'students','[]'))x;
return jsonb_build_object('ok',true,'revision',md5(old::text),'general',old->'generalMaterials','students',rows);end if;
if md5(old::text) is distinct from p_revision then return jsonb_build_object('ok',false,'error','Data telah berubah. Muat ulang kelas.');end if;
if length(coalesce(p_general,''))>4000 or (p_individual is not null and jsonb_typeof(p_individual)<>'array') then return jsonb_build_object('ok',false,'error','Materi tidak valid');end if;
nxt:=old;notes:=coalesce(old->'studentNotes','{}');materials:=coalesce(old->'studentMaterials','{}');
if length(trim(coalesce(p_general,'')))>0 then nxt:=nxt||jsonb_build_object('generalMaterials',coalesce(old->'generalMaterials','[]')||jsonb_build_array(jsonb_build_object('text',trim(p_general),'at',stamp)));end if;
for ch in select value from jsonb_array_elements(coalesce(p_individual,'[]')) loop
did:=ch->>'did';if did is null or not exists(select 1 from jsonb_array_elements(old->'students')x where x->>'did'=did) or length(coalesce(ch->>'note',''))>4000 or length(coalesce(ch->>'material',''))>4000 then return jsonb_build_object('ok',false,'error','Data siswa tidak valid');end if;
if ch?'note' then notes:=jsonb_set(notes,array[did],to_jsonb(coalesce(ch->>'note','')),true);end if;
if length(trim(coalesce(ch->>'material','')))>0 then materials:=jsonb_set(materials,array[did],coalesce(materials->did,'[]')||jsonb_build_array(jsonb_build_object('text',trim(ch->>'material'),'at',stamp)),true);end if;
end loop;
nxt:=nxt||jsonb_build_object('studentNotes',notes,'studentMaterials',materials);
if p_finish then nxt:=nxt||jsonb_build_object('status','finished','finishedAt',stamp,'finishedBy',a);end if;
if nxt=old then return jsonb_build_object('ok',false,'error','Tidak ada perubahan');end if;
ver:=greatest(coalesce((old->>'_version')::bigint,0),coalesce((select version from public.ppg_class_session where session_id=p_session and scope=p_scope),0))+1;
nxt:=nxt||jsonb_build_object('_version',ver,'_updatedAt',stamp,'_updatedBy',a);
update public.ppg_state set payload=(select jsonb_agg(case when e->>'id'=p_session then nxt else e end order by o) from jsonb_array_elements(st.payload) with ordinality t(e,o)),updated_by=a,updated_at=stamp where id=st.id;
update public.ppg_class_session set payload=nxt,status=nxt->>'status',version=ver,finished_at=case when p_finish then stamp else finished_at end,updated_by=a,updated_at=stamp where session_id=p_session and scope=p_scope;
insert into private.ppg_review_edit_log(scope,session_id,actor_did,reason,before_payload,after_payload) values(p_scope,p_session,a,case when p_finish then 'Selesaikan kelas' else 'Materi dan catatan' end,old,nxt);
return jsonb_build_object('ok',true,'revision',md5(nxt::text));
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_review_teacher_attendance(p_scope text, p_session text, p_month text, p_revision text DEFAULT NULL::text, p_changes jsonb DEFAULT NULL::jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_review_operational_actor(); d jsonb; st public.ppg_state%rowtype; old jsonb; nxt jsonb; roster jsonb; att jsonb; ch jsonb; prior jsonb; ord bigint; nm text; stamp timestamptz:=clock_timestamp(); ver bigint;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
d:=public.ppg_review_staff_detail(p_scope,p_session,p_month);
if not coalesce((d->>'ok')::boolean,false) or not coalesce((d->>'eligibleEditor')::boolean,false) then return jsonb_build_object('ok',false,'error','Hak edit tidak diberikan');end if;
select e into old from jsonb_array_elements(st.payload)e where e->>'id'=p_session;
if old is null or old->>'status' not in ('active','finished') then return jsonb_build_object('ok',false,'error','Kelas tidak dapat diedit');end if;
select coalesce(jsonb_agg(jsonb_build_object('did',j.did,'nama',j.nama) order by j.nama),'[]') into roster from public.jamaah_desa j where j.tgl_meninggal is null and j.status_sambung='Tetap' and (j.did=old->>'teacherDid' or exists(select 1 from private.ppg_review_class_options(j.did)o where o.scope=p_scope and not public.ppg_owner_can_manage(j.did)) or exists(select 1 from jsonb_array_elements(coalesce(old->'teacherAttendance','[]')) x where x->>'did'=j.did));
att:=coalesce(old->'teacherAttendance','[]');
if p_revision is null then return jsonb_build_object('ok',true,'revision',md5(old::text),'roster',roster,'attendance',att);end if;
if md5(old::text) is distinct from p_revision then return jsonb_build_object('ok',false,'error','Data telah berubah. Muat ulang kelas.');end if;
if length(trim(coalesce(p_reason,''))) not between 3 and 500 or p_changes is null or jsonb_typeof(p_changes)<>'array' then return jsonb_build_object('ok',false,'error','Alasan atau perubahan tidak valid');end if;
if jsonb_array_length(p_changes) not between 1 and 100 or (select count(distinct x->>'did') from jsonb_array_elements(p_changes)x)<>jsonb_array_length(p_changes) then return jsonb_build_object('ok',false,'error','Daftar guru tidak valid');end if;
for ch in select value from jsonb_array_elements(p_changes) loop
select x->>'nama' into nm from jsonb_array_elements(roster)x where x->>'did'=ch->>'did';
if nm is null or coalesce(ch->>'status','') not in ('Hadir','Izin','Sakit','Belum Hadir') then return jsonb_build_object('ok',false,'error','Guru atau status tidak valid');end if;
select e,o into prior,ord from jsonb_array_elements(att) with ordinality t(e,o) where e->>'did'=ch->>'did' limit 1;
if found then att:=jsonb_set(att,array[(ord-1)::text],prior||jsonb_build_object('status',ch->>'status','at',stamp,'source','review','correctedBy',a));
else att:=att||jsonb_build_array(jsonb_build_object('did',ch->>'did','nama',nm,'status',ch->>'status','at',stamp,'source','review','correctedBy',a));end if;
end loop;
ver:=greatest(coalesce((old->>'_version')::bigint,0),coalesce((select version from public.ppg_class_session where session_id=p_session and scope=p_scope),0))+1;
nxt:=old||jsonb_build_object('teacherAttendance',att,'_version',ver,'_updatedAt',stamp,'_updatedBy',a);
update public.ppg_state set payload=(select jsonb_agg(case when e->>'id'=p_session then nxt else e end order by o) from jsonb_array_elements(st.payload) with ordinality t(e,o)),updated_by=a,updated_at=stamp where id=st.id;
update public.ppg_class_session set payload=nxt,version=ver,updated_by=a,updated_at=stamp where session_id=p_session and scope=p_scope;
insert into private.ppg_review_edit_log(scope,session_id,actor_did,reason,before_payload,after_payload) values(p_scope,p_session,a,'Absensi guru: '||trim(p_reason),old,nxt);
return jsonb_build_object('ok',true,'revision',md5(nxt::text));
end $function$
;

do $grant$ declare r record; begin
 for r in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('ppg_review_names','ppg_review_login','ppg_review_logout','ppg_review_unlock') loop
 execute format('revoke all on function %s from public,anon,authenticated',r.sig);
 execute format('grant execute on function %s to anon,authenticated',r.sig);
 end loop;
end $grant$;

-- Independent PPG push registration: no changes to JAWARA subscriptions or root service worker.
create table private.ppg_review_push_subscription(
 endpoint text primary key, did text not null, subscription jsonb not null,
 updated_at timestamptz not null default now()
);
alter table private.ppg_review_push_subscription enable row level security;
revoke all on private.ppg_review_push_subscription from public,anon,authenticated;
create index ppg_review_push_did on private.ppg_review_push_subscription(did);
create table private.ppg_review_push_job(
 id uuid primary key default gen_random_uuid(), message_id bigint not null unique,
 capability text not null default encode(extensions.gen_random_bytes(32),'hex'),
 status text not null default 'pending', attempts int not null default 0,
 created_at timestamptz not null default now(), dispatched_at timestamptz, claimed_at timestamptz,
 result jsonb
);
alter table private.ppg_review_push_job enable row level security;
revoke all on private.ppg_review_push_job from public,anon,authenticated;

create or replace function public.ppg_review_push(p_action text,p_subscription jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text; endpoint text:=p_subscription->>'endpoint';
begin
 if p_action='remove' then
 a:=private.ppg_review_operational_actor();
 if a is null then return jsonb_build_object('ok',false,'error','Sesi tidak valid');end if;
 delete from private.ppg_review_push_subscription s where s.endpoint=ppg_review_push.endpoint and did=a;
 return jsonb_build_object('ok',true);
 end if;
 a:=private.ppg_review_actor();
 if a is null then return jsonb_build_object('ok',false,'error','Buka komunikasi dengan PIN terlebih dahulu');end if;
 -- Limit to browser push providers, preventing server-side requests to arbitrary URLs.
 if p_action<>'save' or endpoint is null or length(endpoint)>3000 or endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/' or
 coalesce(p_subscription->'keys'->>'p256dh','')!~'^[A-Za-z0-9_-]{87}=?$' or coalesce(p_subscription->'keys'->>'auth','')!~'^[A-Za-z0-9_-]{22}={0,2}$' then
 return jsonb_build_object('ok',false,'error','Subscription push tidak valid');end if;
 if (select count(*) from private.ppg_review_push_subscription where did=a and ppg_review_push_subscription.endpoint<>ppg_review_push.endpoint)>=10 then return jsonb_build_object('ok',false,'error','Batas 10 perangkat tercapai');end if;
 insert into private.ppg_review_push_subscription(endpoint,did,subscription) values(endpoint,a,p_subscription)
 on conflict(endpoint) do update set did=excluded.did,subscription=excluded.subscription,updated_at=now();
 return jsonb_build_object('ok',true);
end $$;

create or replace function private.ppg_review_dispatch_push() returns void
language plpgsql security definer set search_path='' as $$
declare j record;
begin
 for j in select * from private.ppg_review_push_job where attempts<5 and created_at>now()-interval '24 hours'
 and (status='pending' or (status='processing' and claimed_at<now()-interval '2 minutes'))
 and (dispatched_at is null or dispatched_at<now()-interval '2 minutes') order by created_at limit 10 for update skip locked loop
 perform net.http_post(url:='https://skltbmcrqutevmtcxqxj.supabase.co/functions/v1/ppg-review-push',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNrbHRibWNycXV0ZXZtdGN4cXhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2NzM5ODIsImV4cCI6MjA5MTI0OTk4Mn0._nogUZg5UylVyP45QTGYw69u76pNxGryj9hZORIfE_A'),
 body:=jsonb_build_object('id',j.id,'token',j.capability),timeout_milliseconds:=10000);
 update private.ppg_review_push_job set attempts=attempts+1,dispatched_at=now() where id=j.id;
 end loop;
end $$;
revoke all on function private.ppg_review_dispatch_push() from public,anon,authenticated;

create or replace function private.ppg_review_enqueue_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.ppg_review_participant p join private.ppg_review_push_subscription s on s.did=p.did where p.thread_id=new.thread_id and p.did<>new.sender_did) then
 insert into private.ppg_review_push_job(message_id) values(new.id) on conflict do nothing;
 -- Keep saving messages independent of dispatch availability. Cron retries pending jobs.
 begin perform private.ppg_review_dispatch_push();exception when others then null;end;
 end if;
 return new;
end $$;
revoke all on function private.ppg_review_enqueue_push() from public,anon,authenticated;
create trigger ppg_review_message_push after insert on private.ppg_review_message for each row execute function private.ppg_review_enqueue_push();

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
 where p.thread_id=tid and p.did<>m.sender_did and coalesce(p.last_read,'-infinity')<m.created_at;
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
 update private.ppg_review_push_job set status=case when exists(select 1 from jsonb_array_elements(p_results) x where x->>'status'='retry') then 'pending' else 'done' end,result=p_results where id=p_id;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.ppg_review_push(text,jsonb) from public,anon,authenticated;
grant execute on function public.ppg_review_push(text,jsonb) to anon,authenticated;
revoke all on function public.ppg_review_push_claim(uuid,text),public.ppg_review_push_complete(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ppg_review_push_claim(uuid,text),public.ppg_review_push_complete(uuid,text,jsonb) to service_role;
select cron.schedule('ppg-review-push-retry','* * * * *','select private.ppg_review_dispatch_push()');
