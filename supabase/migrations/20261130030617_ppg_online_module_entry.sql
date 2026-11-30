-- Module selection is public by chosen identity; PIN is checked at each module entry.
create table private.ppg_online_entry(
 token_hash text primary key, selected_hash text not null, did text not null,
 module text not null check(module in ('database','ppg')), verified boolean not null,
 lock_updated_at timestamptz, expires_at timestamptz not null, created_at timestamptz not null default now()
);
alter table private.ppg_online_entry enable row level security;
revoke all on private.ppg_online_entry from public,anon,authenticated;
create index ppg_online_entry_session on private.ppg_online_entry(selected_hash);

create or replace function private.ppg_online_selected_actor() returns text
language sql stable security definer set search_path='' as $$
 select j.did from private.ppg_review_session s join public.jamaah_desa j on j.did=s.did
 where s.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session',''),'sha256'),'hex') and s.expires_at>now() and j.status_sambung='Tetap' and j.tgl_meninggal is null
$$;
create or replace function private.ppg_online_actor() returns text
language sql stable security definer set search_path='' as $$
 select e.did from private.ppg_online_entry e
 left join private.ubnb_login_lock l on l.did=e.did
 where e.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-entry',''),'sha256'),'hex')
 and e.selected_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session',''),'sha256'),'hex')
 and e.did=private.ppg_online_selected_actor() and e.module='ppg' and e.expires_at>now()
 and (l.method is null or (e.verified and e.lock_updated_at=l.updated_at))
$$;
create or replace function private.ppg_online_private_actor() returns text
language sql stable security definer set search_path='' as $$
 select e.did from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did
 where e.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-entry',''),'sha256'),'hex')
 and e.did=private.ppg_online_actor() and e.verified and e.lock_updated_at=l.updated_at
 and exists(select 1 from private.ppg_review_pin_session p where p.did=e.did and p.expires_at>now() and p.token_hash=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-pin',''),'sha256'),'hex'))
$$;

create or replace function public.ppg_online_names(p_query text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r jsonb;
begin
 if length(trim(coalesce(p_query,''))) not between 2 and 100 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into r from (select did,nama,kelompok_nama as "group" from public.jamaah_desa where status_sambung='Tetap' and tgl_meninggal is null and kelompok_nama in ('PW1','PW2','PW3','PW4') and strpos(lower(nama),lower(trim(p_query)))>0 order by nama,kelompok_nama limit 40)x;
 return jsonb_build_object('ok',true,'people',r);
end $$;
create or replace function public.ppg_online_selected() returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_selected_actor(); j public.jamaah_desa%rowtype;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Sesi berakhir. Pilih nama di Dashboard Kelompok.');end if;
 select * into j from public.jamaah_desa where did=a;
 return jsonb_build_object('ok',true,'did',a,'name',j.nama,'group',j.kelompok_nama);
end $$;
create or replace function public.ppg_online_select(p_did text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tok text; j public.jamaah_desa%rowtype;
begin
 select * into j from public.jamaah_desa where did=p_did and status_sambung='Tetap' and tgl_meninggal is null and kelompok_nama in ('PW1','PW2','PW3','PW4');
 if not found then return jsonb_build_object('ok',false,'error','Nama tidak tersedia');end if;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ppg_review_session(token_hash,did,expires_at) values(encode(extensions.digest(tok,'sha256'),'hex'),j.did,now()+interval '2 hours');
 return jsonb_build_object('ok',true,'token',tok,'expires_at',now()+interval '2 hours','did',j.did,'name',j.nama,'group',j.kelompok_nama);
end $$;

create or replace function public.ppg_online_access(p_module text,p_action text default 'status',p_pin text default null,p_confirm text default null,p_grant text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_selected_actor(); l private.ubnb_login_lock%rowtype; tok text; ptok text; granttok text; tries int; bucket text; verified boolean:=false; hdr jsonb; identityj jsonb; profile jsonb;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Sesi berakhir. Pilih nama kembali.');end if;
 if p_module is null or p_module not in ('database','ppg') then return jsonb_build_object('ok',false,'error','Modul tidak valid');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubnb-module-pin:'||a,0));
 select * into l from private.ubnb_login_lock where did=a for update;
 if p_action='status' then return jsonb_build_object('ok',true,'enabled',l.method is not null,'method',l.method);end if;
 if p_action='skip' then
 if l.method is not null then return jsonb_build_object('ok',false,'error','Kunci sudah aktif. Verifikasi untuk masuk.');end if;
 elsif p_action in ('set','verify') then
 bucket:=encode(extensions.digest('ppg-online-account:'||a,'sha256'),'hex');
 insert into private.ppg_review_pin_limit values(bucket,now(),1) on conflict(bucket) do update set attempts=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then 1 else private.ppg_review_pin_limit.attempts+1 end,window_start=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then now() else private.ppg_review_pin_limit.window_start end returning attempts into tries;
 if tries>5 then return jsonb_build_object('ok',false,'error','Terlalu banyak percobaan. Coba lagi setelah 15 menit.');end if;
 if p_pin is null or p_pin!~'^[0-9]{6}$' then return jsonb_build_object('ok',false,'error','PIN harus tepat 6 angka');end if;
 if p_action='set' then
 if l.method is not null then return jsonb_build_object('ok',false,'error','Kunci sudah aktif. Masukkan PIN existing.');end if;
 if p_confirm is distinct from p_pin then return jsonb_build_object('ok',false,'error','Konfirmasi PIN tidak sama');end if;
 -- Preserve an already enrolled review PIN instead of letting name selection replace it.
 if exists(select 1 from private.ppg_review_pin where did=a and extensions.crypt(p_pin,pin_hash) is distinct from pin_hash) then return jsonb_build_object('ok',false,'error','Gunakan PIN komunikasi yang sudah Anda buat.');end if;
 insert into private.ubnb_login_lock(did,method,pin_hash,prompt_disabled,last_verified_at) values(a,'pin',extensions.crypt(p_pin,extensions.gen_salt('bf',10)),false,now()) on conflict(did) do update set method='pin',pin_hash=excluded.pin_hash,prompt_disabled=false,updated_at=now(),last_verified_at=now();
 select * into l from private.ubnb_login_lock where did=a;
 verified:=true;
 else
 if l.method is distinct from 'pin' or l.pin_hash is null or extensions.crypt(p_pin,l.pin_hash) is distinct from l.pin_hash then return jsonb_build_object('ok',false,'error','PIN Kunci Login salah');end if;
 verified:=true;
 end if;
 elsif p_action='biometric' then
 if l.method is distinct from 'webauthn' or not private.ubnb_login_grant_valid(a,p_grant) then return jsonb_build_object('ok',false,'error','Verifikasi biometrik tidak valid');end if;
 verified:=true;
 else return jsonb_build_object('ok',false,'error','Aksi tidak tersedia');end if;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ppg_online_entry(token_hash,selected_hash,did,module,verified,lock_updated_at,expires_at)
 values(encode(extensions.digest(tok,'sha256'),'hex'),encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-session',''),'sha256'),'hex'),a,p_module,verified,l.updated_at,now()+interval '2 hours');
 if verified then
 ptok:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ppg_review_pin_session(token_hash,did,expires_at) values(encode(extensions.digest(ptok,'sha256'),'hex'),a,now()+interval '2 hours');
 granttok:=private.ubnb_login_issue_grant(a,l.method);
 end if;
 profile:=public.dashboard_pengurus_profile(a);
 if p_module='ppg' then
 hdr:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 perform set_config('request.headers',(hdr||jsonb_build_object('x-ubnb-ppg-entry',tok))::text,true);
 identityj:=public.ppg_online_identity();
 perform set_config('request.headers',hdr::text,true);
 end if;
 return jsonb_build_object('ok',true,'entry_token',tok,'pin_token',ptok,'verified',verified,'identity',identityj,'profile',profile,'grant_token',granttok,'expires_at',now()+interval '2 hours');
end $$;

create or replace function public.ppg_online_family_extra(p_token text,p_month text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_actor();
begin
 if a is null or not exists(select 1 from private.kbm_family_session where token_hash=encode(extensions.digest(coalesce(p_token,''),'sha256'),'hex') and member_did=a and expires_at>now()) then return jsonb_build_object('ok',false,'error','Akses laporan keluarga ditolak');end if;
 return public.ppg_review_family_extra(p_token,p_month);
end $$;

CREATE OR REPLACE FUNCTION public.ppg_online_identity()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); ctx jsonb; ident private.ubnb_absen_id%rowtype; tok text; isparent boolean; nm text;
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
return jsonb_build_object('ok',true,'did',a,'name',nm,'group',(select kelompok_nama from public.jamaah_desa where did=a),'workspace',public.ppg_owner_can_manage(a) or exists(select 1 from unnest(array['DESA','PW1','PW2','PW3','PW4']) g where public.ppg_state_can_access(a,g,false)),'parent',isparent,'family_token',tok,'staff',public.ppg_owner_can_manage(a) or exists(select 1 from private.ppg_review_class_options(a)) or exists(select 1 from unnest(array['DESA','PW1','PW2','PW3','PW4']) g where public.ppg_state_can_access(a,g,false)) or exists(select 1 from public.ubnb_pengurus where did=a and aktif and dapukan in ('BK Desa','BK Kelompok')));
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_online_staff_monitor(p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); owner_access boolean; scopes text[]; teacher_scopes text[]; outj jsonb; profile jsonb;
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

CREATE OR REPLACE FUNCTION public.ppg_online_staff_detail(p_scope text, p_session text, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); allowed jsonb; v jsonb; own boolean; assigned boolean;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
allowed:=public.ppg_online_staff_monitor(p_month);
if not coalesce((allowed->>'ok')::boolean,false) or not exists(select 1 from jsonb_array_elements(coalesce(allowed->'sessions','[]'::jsonb)) x where x->>'id'=p_session and x->>'scope'=p_scope) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
select e into v from public.ppg_state s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end)e where s.scope=p_scope and s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and e->>'id'=p_session limit 1;
if v is null then return jsonb_build_object('ok',false,'error','Kelas tidak ditemukan');end if;
own:=public.ppg_owner_can_manage(a);
assigned:=exists(select 1 from public.ppg_state s where s.scope=p_scope and s.owner_did='' and ((s.state_key='ubnb_ppg_v46_teacher_classes' and jsonb_typeof(s.payload->a)='array' and jsonb_array_length(case when jsonb_typeof(s.payload->a)='array' then s.payload->a else '[]'::jsonb end)>0) or (s.state_key='ubnb_ppg_v34_teacher_assign' and coalesce(s.payload->>a,'')<>'')));
return jsonb_build_object('ok',true,'session',jsonb_build_object('id',v->>'id','date',v->>'date','className',v->>'className','teacherName',v->>'teacherName','status',v->>'status','generalMaterials',v->'generalMaterials','classLearning',v->'classLearning','students',(select coalesce(jsonb_agg(jsonb_build_object('nama',x->>'nama','status',x->>'status','className',x->>'className')),'[]'::jsonb) from jsonb_array_elements(coalesce(v->'students','[]'::jsonb)) x),'teacherAttendance',(select coalesce(jsonb_agg(jsonb_build_object('nama',x->>'nama','status',x->>'status')),'[]'::jsonb) from jsonb_array_elements(coalesce(v->'teacherAttendance','[]'::jsonb))x)),'eligibleEditor',own or (assigned and (v->>'teacherDid'=a or v->>'startedByDid'=a)),'revision',md5(v::text));
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_online_staff_edit(p_scope text, p_session text, p_month text, p_revision text, p_reason text, p_date date DEFAULT NULL::date, p_changes jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); accessj jsonb; st public.ppg_state%rowtype; old jsonb; nxt jsonb; students jsonb; ch jsonb; prior jsonb; ord bigint; stamp timestamptz:=clock_timestamp(); diff jsonb:='[]'; newversion bigint; actorname text;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
if p_scope not in ('PW1','PW2','PW3','PW4') then return jsonb_build_object('ok',false,'error','Scope tidak valid');end if;
if length(trim(coalesce(p_reason,''))) not between 3 and 500 then return jsonb_build_object('ok',false,'error','Alasan wajib diisi (3–500 karakter)');end if;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
if not found then return jsonb_build_object('ok',false,'error','Kelas tidak ditemukan');end if;
accessj:=public.ppg_online_staff_detail(p_scope,p_session,p_month);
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

CREATE OR REPLACE FUNCTION public.ppg_online_edit_roster(p_scope text, p_session text, p_month text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb; rows jsonb;
begin
d:=public.ppg_online_staff_detail(p_scope,p_session,p_month);
if not coalesce((d->>'ok')::boolean,false) or not coalesce((d->>'eligibleEditor')::boolean,false) then return jsonb_build_object('ok',false,'error','Hak edit tidak diberikan');end if;
select coalesce(jsonb_agg(jsonb_build_object('did',x->>'did','nama',x->>'nama','status',x->>'status')),'[]') into rows from public.ppg_state s cross join lateral jsonb_array_elements(s.payload)e cross join lateral jsonb_array_elements(coalesce(e->'students','[]')) x where s.scope=p_scope and s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and e->>'id'=p_session;
return jsonb_build_object('ok',true,'students',rows,'revision',d->>'revision','date',d->'session'->>'date');
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_online_open_class(p_scope text DEFAULT NULL::text, p_class text DEFAULT NULL::text, p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); nm text; st public.ppg_state%rowtype; roster jsonb; v jsonb; sid text; stamp timestamptz:=clock_timestamp(); opts jsonb;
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

CREATE OR REPLACE FUNCTION public.ppg_online_learning(p_scope text, p_session text, p_month text, p_revision text DEFAULT NULL::text, p_general text DEFAULT NULL::text, p_individual jsonb DEFAULT NULL::jsonb, p_finish boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); d jsonb; st public.ppg_state%rowtype; old jsonb; nxt jsonb; rows jsonb; ch jsonb; did text; notes jsonb; materials jsonb; stamp timestamptz:=clock_timestamp(); ver bigint;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
d:=public.ppg_online_staff_detail(p_scope,p_session,p_month);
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

CREATE OR REPLACE FUNCTION public.ppg_online_teacher_attendance(p_scope text, p_session text, p_month text, p_revision text DEFAULT NULL::text, p_changes jsonb DEFAULT NULL::jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_actor(); d jsonb; st public.ppg_state%rowtype; old jsonb; nxt jsonb; roster jsonb; att jsonb; ch jsonb; prior jsonb; ord bigint; nm text; stamp timestamptz:=clock_timestamp(); ver bigint;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select * into st from public.ppg_state where scope=p_scope and owner_did='' and state_key='ubnb_ppg_v37_classes' for update;
d:=public.ppg_online_staff_detail(p_scope,p_session,p_month);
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
select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'topic',t.topic,'child_did',t.child_did,'child_name',j.nama,'created_at',t.created_at,'unread',(select count(*) from private.ppg_review_message m where m.thread_id=t.id and m.sender_did<>a and m.created_at>coalesce(p.last_read,'-infinity'::timestamptz)),'participants',(select jsonb_agg(k.nama order by k.nama) from private.ppg_review_participant v join public.jamaah_desa k on k.did=v.did where v.thread_id=t.id)) order by t.created_at desc),'[]'::jsonb) into rs from private.ppg_review_participant p join private.ppg_review_thread t on t.id=p.thread_id join public.jamaah_desa j on j.did=t.child_did where p.did=a;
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

CREATE OR REPLACE FUNCTION public.ppg_online_children()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_private_actor(); outj jsonb; ctx jsonb;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
ctx:=private.kbm_family_context(a);
with parent_kids as (select x->>'did' did from jsonb_array_elements(coalesce(ctx->'children','[]'::jsonb)) x where exists(select 1 from jsonb_array_elements(coalesce(ctx->'parents','[]'::jsonb)) p where p->>'did'=a)),
teacher_kids as (select distinct x->>'did' did from public.ppg_state s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end) e cross join lateral jsonb_array_elements(coalesce(e->'students','[]'::jsonb)) x where s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and coalesce(e->>'status','') not in ('deleted','cancelled','dibatalkan','batal') and not exists(select 1 from private.ppg_deleted_session d where d.scope=s.scope and d.session_id=e->>'id') and (e->>'teacherDid'=a or exists(select 1 from jsonb_array_elements(coalesce(e->'teacherAttendance','[]'::jsonb)) t where t->>'did'=a and t->>'status'='Hadir'))),
bk_kids as(select j.did from public.jamaah_desa j where exists(select 1 from public.ubnb_pengurus p where p.did=a and p.aktif and (p.dapukan='BK Desa' or (p.dapukan='BK Kelompok' and p.kelompok_nama=j.kelompok_nama)))),
ids as(select did from parent_kids union select did from teacher_kids union select did from bk_kids)
select coalesce(jsonb_agg(jsonb_build_object('did',j.did,'nama',j.nama,'group',j.kelompok_nama,'class',coalesce(j.kelas_kbm,j.kelas_usia)) order by j.kelompok_nama,j.nama),'[]'::jsonb) into outj from ids i join public.jamaah_desa j on j.did=i.did where j.status_sambung='Tetap' and j.tgl_meninggal is null and j.status_nikah='Belum Menikah' and exists(select 1 from jsonb_array_elements(coalesce(private.kbm_family_context(j.did)->'children','[]'::jsonb)) k where k->>'did'=j.did);
return jsonb_build_object('ok',true,'children',outj);
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_online_photos(p_action text, p_thread uuid, p_photo uuid DEFAULT NULL::uuid, p_jpeg text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_private_actor(); m bigint; b bytea; result jsonb;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
if not exists(select 1 from private.ppg_review_participant where thread_id=p_thread and did=a) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
if p_action='list' then select coalesce(jsonb_agg(jsonb_build_object('id',id,'message_id',message_id) order by message_id),'[]'::jsonb) into result from (select id,message_id from private.ppg_review_photo where thread_id=p_thread order by message_id desc limit 200) t;return jsonb_build_object('ok',true,'photos',result);
elsif p_action='get' then select jsonb_build_object('ok',true,'jpeg',encode(jpeg,'base64')) into result from private.ppg_review_photo where thread_id=p_thread and id=p_photo;return coalesce(result,jsonb_build_object('ok',false,'error','Foto tidak ditemukan'));
elsif p_action='send' then
if p_jpeg is null or length(p_jpeg)>400000 or p_jpeg !~ '^[A-Za-z0-9+/]+={0,2}$' then return jsonb_build_object('ok',false,'error','Foto tidak valid atau terlalu besar');end if;
begin b:=decode(p_jpeg,'base64');exception when others then return jsonb_build_object('ok',false,'error','Foto tidak valid');end;
if octet_length(b) not between 4 and 300000 or substring(b from 1 for 3)<>decode('ffd8ff','hex') or substring(b from octet_length(b)-1 for 2)<>decode('ffd9','hex') then return jsonb_build_object('ok',false,'error','Hanya JPEG hingga 300 KB');end if;
if (select count(*) from private.ppg_review_photo f join private.ppg_review_message m on m.id=f.message_id where m.sender_did=a and f.created_at>now()-interval '1 hour')>=20 then return jsonb_build_object('ok',false,'error','Batas pengiriman foto per jam tercapai');end if;
insert into private.ppg_review_message(thread_id,sender_did,body) values(p_thread,a,'Foto') returning id into m;
insert into private.ppg_review_photo(thread_id,message_id,jpeg) values(p_thread,m,b);
return jsonb_build_object('ok',true);
end if;return jsonb_build_object('ok',false,'error','Aksi tidak tersedia');
end $function$
;

CREATE OR REPLACE FUNCTION public.ppg_online_followup(p_action text, p_thread uuid, p_id uuid DEFAULT NULL::uuid, p_task text DEFAULT NULL::text, p_assignee text DEFAULT NULL::text, p_due date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_private_actor(); r jsonb; fid uuid;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
if not exists(select 1 from private.ppg_review_participant where thread_id=p_thread and did=a) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
if p_action='list' then
select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'task',f.task,'assignee',j.nama,'due',f.due_date,'status',f.status,'canClose',a in (f.creator_did,f.assignee_did)) order by f.created_at desc),'[]') into r from private.ppg_review_followup f join public.jamaah_desa j on j.did=f.assignee_did where f.thread_id=p_thread;
return jsonb_build_object('ok',true,'tasks',r,'participants',(select jsonb_agg(jsonb_build_object('did',v.did,'nama',j.nama) order by j.nama) from private.ppg_review_participant v join public.jamaah_desa j on j.did=v.did where v.thread_id=p_thread));
elsif p_action='create' then
if length(trim(coalesce(p_task,''))) not between 1 and 1000 or not exists(select 1 from private.ppg_review_participant where thread_id=p_thread and did=p_assignee) then return jsonb_build_object('ok',false,'error','Tugas atau penanggung jawab tidak valid');end if;
insert into private.ppg_review_followup(thread_id,creator_did,assignee_did,task,due_date) values(p_thread,a,p_assignee,trim(p_task),p_due) returning id into fid;
insert into private.ppg_review_message(thread_id,sender_did,body) values(p_thread,a,'Tindak lanjut: '||trim(p_task));
return jsonb_build_object('ok',true,'id',fid);
elsif p_action='close' then
update private.ppg_review_followup set status='done',closed_at=now(),closed_by=a where id=p_id and thread_id=p_thread and status='open' and a in (creator_did,assignee_did) returning id into fid;
if fid is null then return jsonb_build_object('ok',false,'error','Tugas tidak ditemukan atau akses ditolak');end if;
insert into private.ppg_review_message(thread_id,sender_did,body) select p_thread,a,'Tindak lanjut selesai: '||task from private.ppg_review_followup where id=fid;
return jsonb_build_object('ok',true);
end if;return jsonb_build_object('ok',false,'error','Aksi tidak valid');end $function$
;

CREATE OR REPLACE FUNCTION private.ppg_online_contacts(p_child text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text:=private.ppg_online_private_actor(); c public.jamaah_desa%rowtype; ctx jsonb; parents text[]; teachers text[]; bks text[]; outj jsonb;
begin
if a is null then return jsonb_build_object('ok',false,'error','Login individual diperlukan');end if;
select * into c from public.jamaah_desa where did=p_child and tgl_meninggal is null and status_sambung='Tetap';
if not found then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
ctx:=private.kbm_family_context(c.did);
if ctx is null or not exists(select 1 from jsonb_array_elements(ctx->'children') x where x->>'did'=p_child) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
select coalesce(array_agg(x->>'did'),array[]::text[]) into parents from jsonb_array_elements(ctx->'parents') x;
select coalesce(array_agg(distinct t.did),array[]::text[]) into teachers from public.ppg_state s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end) e cross join lateral (select e->>'teacherDid' did union select x->>'did' from jsonb_array_elements(coalesce(e->'teacherAttendance','[]'::jsonb)) x where x->>'status'='Hadir') t where s.scope=c.kelompok_nama and s.owner_did='' and s.state_key='ubnb_ppg_v37_classes' and coalesce(e->>'status','') not in ('deleted','cancelled','dibatalkan','batal') and not exists(select 1 from private.ppg_deleted_session d where d.scope=s.scope and d.session_id=e->>'id') and exists(select 1 from jsonb_array_elements(coalesce(e->'students','[]'::jsonb)) x where x->>'did'=p_child) and t.did is not null;
select coalesce(array_agg(distinct did),array[]::text[]) into bks from public.ubnb_pengurus where aktif and ((dapukan='BK Kelompok' and kelompok_nama=c.kelompok_nama) or dapukan='BK Desa');
if not (a=any(parents||teachers||bks)) then return jsonb_build_object('ok',false,'error','Akses ditolak');end if;
select coalesce(jsonb_agg(jsonb_build_object('did',j.did,'nama',j.nama,'roles',array_remove(array[case when j.did=any(parents) then 'Orang tua' end,case when j.did=any(teachers) then 'Guru' end,case when exists(select 1 from public.ubnb_pengurus p where p.did=j.did and p.aktif and p.dapukan='BK Kelompok' and p.kelompok_nama=c.kelompok_nama) then 'BK Kelompok' end,case when exists(select 1 from public.ubnb_pengurus p where p.did=j.did and p.aktif and p.dapukan='BK Desa') then 'BK Desa' end],null)) order by j.nama),'[]'::jsonb) into outj from public.jamaah_desa j where j.did<>a and j.tgl_meninggal is null and j.status_sambung='Tetap' and ((a=any(parents) and j.did=any(teachers||bks)) or (a=any(teachers) and j.did=any(parents||bks)) or (a=any(bks) and j.did=any(parents||teachers||bks)));
return jsonb_build_object('ok',true,'contacts',outj);
end $function$
;

-- Backend checks for legacy PPG workspace; no mutable client roles are accepted.
create or replace function public.ppg_online_workspace() returns jsonb language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_actor(); profile jsonb;
begin
 if a is null or not (public.ppg_owner_can_manage(a) or exists(select 1 from unnest(array['DESA','PW1','PW2','PW3','PW4']) g where public.ppg_state_can_access(a,g,false))) then return jsonb_build_object('ok',false,'error','Akses pengelolaan PPG tidak diberikan');end if;
 profile:=public.dashboard_pengurus_profile(a);
 return jsonb_build_object('ok',true,'profile',profile);
end $$;
do $grants$ declare r record;begin
 for r in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'ppg_online_%' loop
 execute format('revoke all on function %s from public,anon,authenticated',r.sig);
 execute format('grant execute on function %s to anon,authenticated',r.sig);
 end loop;
 for r in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'ppg_online_%' loop
 execute format('revoke all on function %s from public,anon,authenticated',r.sig);
 end loop;
end $grants$;

create or replace function public.ppg_online_push(p_action text,p_subscription jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text; v_endpoint text:=p_subscription->>'endpoint';
begin
 if p_action='remove' then
 a:=private.ppg_online_selected_actor();
 if a is null then return jsonb_build_object('ok',false,'error','Sesi tidak valid');end if;
 delete from private.ppg_review_push_subscription s where s.endpoint=v_endpoint and did=a;
 return jsonb_build_object('ok',true);
 end if;
 a:=private.ppg_online_private_actor();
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

revoke all on function public.ppg_online_push(text,jsonb) from public,anon,authenticated;
grant execute on function public.ppg_online_push(text,jsonb) to anon,authenticated;
