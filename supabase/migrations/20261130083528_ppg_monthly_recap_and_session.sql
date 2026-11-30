create or replace function public.ppg_online_access(p_module text,p_action text default 'status',p_pin text default null,p_confirm text default null,p_grant text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_selected_actor(); l private.ubnb_login_lock%rowtype; tok text; ptok text; granttok text; tries int; v_bucket text; verified boolean:=false; hdr jsonb; identityj jsonb; profile jsonb;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Sesi berakhir. Pilih nama kembali.');end if;
 if p_module is null or p_module not in ('database','ppg') then return jsonb_build_object('ok',false,'error','Modul tidak valid');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubnb-module-pin:'||a,0));
 select * into l from private.ubnb_login_lock where did=a for update;
 if p_action='status' then return jsonb_build_object('ok',true,'enabled',l.method is not null,'method',l.method);end if;
 if p_action='reuse' then
   -- Only the original, PIN-verified entry for this selected session can renew UI access.
   if l.method is null or private.ppg_online_actor() is distinct from a then
     return jsonb_build_object('ok',false,'error','Verifikasi sesi diperlukan');
   end if;
   verified:=true;
 elsif p_action='skip' then
 if l.method is not null then return jsonb_build_object('ok',false,'error','Kunci sudah aktif. Verifikasi untuk masuk.');end if;
 elsif p_action in ('set','verify') then
 v_bucket:=encode(extensions.digest('ppg-online-account:'||a,'sha256'),'hex');
 insert into private.ppg_review_pin_limit values(v_bucket,now(),1) on conflict(bucket) do update set attempts=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then 1 else private.ppg_review_pin_limit.attempts+1 end,window_start=case when private.ppg_review_pin_limit.window_start<now()-interval '15 minutes' then now() else private.ppg_review_pin_limit.window_start end returning attempts into tries;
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
 delete from private.ppg_review_pin_limit where bucket=encode(extensions.digest('ppg-online-account:'||a,'sha256'),'hex');
 ptok:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ppg_online_pin_session(token_hash,did,expires_at) values(encode(extensions.digest(ptok,'sha256'),'hex'),a,now()+interval '2 hours');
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

-- The verified owner identity and active MT assignments are authoritative.
create function private.ppg_report_scopes(actor text) returns text[]
language sql stable set search_path='' as $$
 select case when actor='4075' and public.ppg_owner_can_manage(actor)
   then array['Desa','PW1','PW2','PW3','PW4']::text[]
   else coalesce((select array_agg(distinct p.kelompok_nama order by p.kelompok_nama)
     from public.ubnb_pengurus p join public.jamaah_desa j on j.did=p.did
     where p.did=actor and p.aktif and p.dapukan='MT Kelompok'
       and p.kelompok_nama in ('PW1','PW2','PW3','PW4')
       and j.status_sambung='Tetap' and j.tgl_meninggal is null),array[]::text[])
   end
$$;
revoke all on function private.ppg_report_scopes(text) from public,anon,authenticated;

create function public.ppg_monthly_report_access() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('ok',true,'scopes',private.ppg_report_scopes(private.ppg_online_actor()))
$$;
revoke all on function public.ppg_monthly_report_access() from public,anon,authenticated;
grant execute on function public.ppg_monthly_report_access() to anon,authenticated;
create or replace function public.raport_v2_publish(p_did text,p_grant text,p_scope text,p_start date,p_end date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare g text; pub bigint; c record; snap jsonb; n integer:=0; pn integer:=0;
begin
 if not coalesce(private.ubnb_login_grant_valid(p_did,p_grant),false) then return jsonb_build_object('ok',false,'error','Verifikasi pengurus diperlukan');end if;
 if not (coalesce(p_scope,'')=any(private.ppg_report_scopes(p_did))) then
   return jsonb_build_object('ok',false,'error','Tidak berhak menerbitkan raport pada lingkup ini');
 end if;
 if p_start is null or p_end is null or p_end<p_start or p_end-p_start>365 or p_end>(now() at time zone 'Asia/Jakarta')::date then return jsonb_build_object('ok',false,'error','Periode tidak valid');end if;
 foreach g in array (case when p_scope='Desa' then array['PW1','PW2','PW3','PW4'] else array[p_scope] end) loop
  perform pg_advisory_xact_lock(hashtext('raport-v2:'||g));
  insert into private.raport_v2_publication(scope,start_date,end_date,published_by) values(g,p_start,p_end,p_did) returning id into pub;
  for c in select distinct on (case when sym then 'S:'||child_id else 'F:'||family_id end) child_id,sym,case when sym then 'S:'||child_id else 'F:'||family_id end subject from private.kbm_report_children(g) where sym or family_id is not null order by (case when sym then 'S:'||child_id else 'F:'||family_id end),child_id loop
   snap:=private.raport_v2_snapshot(g,c.child_id,p_start,p_end);
   if snap is not null then insert into private.raport_v2_document(publication_id,subject_key,sym,snapshot) values(pub,c.subject,c.sym,snap);n:=n+1;end if;
  end loop;
  for c in
   with members as materialized (select j.did,private.kbm_family_context(j.did) ctx from public.jamaah_desa j where j.kelompok_nama=g and j.status_sambung='Tetap' and j.tgl_meninggal is null)
   select m.did from members m where not (jsonb_array_length(coalesce(m.ctx->'children','[]'::jsonb))>0 and exists(select 1 from jsonb_array_elements(coalesce(m.ctx->'parents','[]'::jsonb)) x where x->>'did'=m.did))
  loop
   snap:=private.raport_v2_personal_snapshot(c.did,p_start,p_end);
   if snap is not null then insert into private.raport_v2_document(publication_id,subject_key,sym,snapshot) values(pub,'P:'||c.did,false,snap);pn:=pn+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('ok',true,'documents',n+pn,'family_documents',n,'personal_documents',pn);
end $$;

create table private.ppg_monthly_recap (
  id bigint generated always as identity primary key,
  scope text not null check (scope in ('PW1','PW2','PW3','PW4')),
  start_date date not null,
  end_date date not null check (end_date >= start_date and end_date-start_date <= 62),
  revision integer not null check (revision > 0),
  source jsonb not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  finalized_by text,
  finalized_at timestamptz,
  unique (scope,start_date,end_date,revision)
);
alter table private.ppg_monthly_recap enable row level security;
revoke all on table private.ppg_monthly_recap from public,anon,authenticated;

create function private.ppg_monthly_recap_source(p_scope text,p_start date,p_end date) returns jsonb
language sql stable set search_path='' as $$
 with state as materialized (
   select state_key,payload from public.ppg_state
   where scope=p_scope and owner_did='' and
    (state_key in ('ubnb_ppg_v37_classes','ubnb_ppg_v33_class_drafts','ubnb_ppg_v34_teacher_assign','ubnb_ppg_v46_teacher_classes')
     or state_key like 'ubnb_ppg_teacher_absence_%' or state_key like 'ubnb_ppg_teacher_attendance_override_%')
 ), sessions as (
   select distinct on (e->>'id') e from state s
   cross join lateral jsonb_array_elements(case when jsonb_typeof(s.payload)='array' then s.payload else '[]'::jsonb end)e
   where s.state_key='ubnb_ppg_v37_classes' and e->>'id' is not null
     and (e->>'date') between p_start::text and p_end::text
     and lower(coalesce(e->>'status','')) in ('active','finished')
     and not exists(select 1 from private.ppg_deleted_session d where d.scope=p_scope and d.session_id=e->>'id')
   order by e->>'id',coalesce(e->>'_updatedAt',e->>'finishedAt',e->>'startedAt','') desc
 ), people as (
   select j.did, j.nama,
     case when coalesce(j.kelas_kbm,j.kelas_usia) in ('Remaja','Dewasa','Usia Nikah')
          then coalesce(j.kelas_kbm,j.kelas_usia)
          else coalesce(d.draft,j.kelas_kbm,j.kelas_usia) end as cls,
     false as sym,
     coalesce(j.kelas_usia in ('Remaja','Dewasa','Usia Nikah') and j.kelas_kbm is null and d.draft is null,false) as "unassignedOlder"
   from public.jamaah_desa j
   left join lateral (select payload->>j.did as draft from state where state_key='ubnb_ppg_v33_class_drafts' limit 1)d on true
   where j.kelompok_nama=p_scope and j.status_sambung='Tetap' and j.status_nikah='Belum Menikah' and j.tgl_meninggal is null
   union all select r.child_id,r.nama,r.cls,true,false from private.kbm_report_children(p_scope) r where r.sym
 ), activities as (
   select k.tanggal as date,k.acara_nama as name,
     coalesce(case when jsonb_typeof(k.final_peserta)='array' then (
       select jsonb_agg(jsonb_build_object('did',p->>'did','status_hadir',coalesce(p->>'status_hadir',p->>'status_kehadiran'),'is_guest',p->>'is_guest'))
       from jsonb_array_elements(k.final_peserta) p
     ) else (
       select jsonb_agg(jsonb_build_object('did',h.jamaah_did,'status_hadir',h.status_hadir))
       from public.ubnb_kegiatan_hadir h where h.kegiatan_id=k.id
     ) end,'[]'::jsonb) as people
   from public.ubnb_kegiatan k where k.tanggal between p_start and p_end
     and coalesce(k.scope_level,'kelompok')='kelompok' and coalesce(k.scope_kelompok,k.kelompok)=p_scope
     and k.status in ('aktif','selesai') and k.acara_nama ~* '(sambung.*kelompok|hasda)'
     and k.acara_nama !~* '(uji coba|ujicoba|testing)'
 )
 select jsonb_build_object(
   'schema',1,'scope',p_scope,'start',p_start,'end',p_end,
   'people',coalesce((select jsonb_agg(to_jsonb(p) order by p.did) from people p),'[]'::jsonb),
   'sessions',coalesce((select jsonb_agg(jsonb_build_object(
       'date',e->>'date','status',e->>'status','className',e->>'className',
       'teacherDid',e->>'teacherDid','teacherName',e->>'teacherName',
       'classLearning',coalesce((select jsonb_agg(jsonb_build_object('className',p->>'className'))
         from jsonb_array_elements(case when jsonb_typeof(e->'classLearning')='array' then e->'classLearning' else '[]'::jsonb end)p),'[]'::jsonb),
       'students',coalesce((select jsonb_agg(jsonb_build_object('did',p->>'did','nama',p->>'nama','className',p->>'className','status',p->>'status','kind',p->>'kind'))
         from jsonb_array_elements(case when jsonb_typeof(e->'students')='array' then e->'students' else '[]'::jsonb end)p),'[]'::jsonb),
       'teacherAttendance',coalesce((select jsonb_agg(jsonb_build_object('did',p->>'did','nama',p->>'nama','status',p->>'status'))
         from jsonb_array_elements(case when jsonb_typeof(e->'teacherAttendance')='array' then e->'teacherAttendance' else '[]'::jsonb end)p),'[]'::jsonb)
       ) order by e->>'date',e->>'id') from sessions),'[]'::jsonb),
   'activities',coalesce((select jsonb_agg(to_jsonb(a) order by a.date,a.name) from activities a),'[]'::jsonb),
   'teacherNames',coalesce((select jsonb_object_agg(j.did,j.nama) from public.jamaah_desa j
      where j.kelompok_nama=p_scope and exists(select 1 from state s where s.state_key in ('ubnb_ppg_v34_teacher_assign','ubnb_ppg_v46_teacher_classes') and s.payload ? j.did)),'{}'::jsonb),
   'teacherCorrections',coalesce((select jsonb_agg(jsonb_build_object('key',s.state_key,'data',jsonb_build_object('date',s.payload->>'date','teacherDid',s.payload->>'teacherDid','nama',s.payload->>'nama','status',s.payload->>'status')) order by s.state_key)
      from state s where (s.state_key like 'ubnb_ppg_teacher_absence_%' or s.state_key like 'ubnb_ppg_teacher_attendance_override_%')
        and s.payload->>'date' between p_start::text and p_end::text),'[]'::jsonb)
 )
$$;
revoke all on function private.ppg_monthly_recap_source(text,date,date) from public,anon,authenticated;

create function public.ppg_monthly_recap(p_action text,p_scope text,p_start date default null,p_end date default null,p_id bigint default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor text:=private.ppg_online_actor(); r private.ppg_monthly_recap; rev integer; data jsonb;
begin
 if p_scope is null or p_scope not in ('PW1','PW2','PW3','PW4') or not p_scope=any(private.ppg_report_scopes(actor)) then
   return jsonb_build_object('ok',false,'error','Rekap hanya tersedia untuk pemilik atau MT kelompok ini');
 end if;
 -- A selected name or a skipped PIN cannot produce or expose a stored attendance recap.
 if actor is null or not exists(select 1 from private.ubnb_login_lock l where l.did=actor and l.method is not null) then
   return jsonb_build_object('ok',false,'error','Verifikasi Kunci Login diperlukan');
 end if;
 if p_action='list' then
   return jsonb_build_object('ok',true,'history',coalesce((
     select jsonb_agg(to_jsonb(h) order by h.end_date desc,h.revision desc,h.id desc) from
      (select id,start_date,end_date,revision,finalized_at from private.ppg_monthly_recap
       where scope=p_scope order by end_date desc,revision desc,id desc limit 60)h
   ),'[]'::jsonb),'last_end',(select max(end_date) from private.ppg_monthly_recap where scope=p_scope and finalized_at is not null));
 elsif p_action='draft' then
   if p_start is null or p_end is null or p_end<p_start or p_end-p_start>62 or p_end>(now() at time zone 'Asia/Jakarta')::date then
     return jsonb_build_object('ok',false,'error','Periode rekap tidak valid');
   end if;
   perform pg_advisory_xact_lock(hashtext('ppg-monthly-recap:'||p_scope));
   select * into r from private.ppg_monthly_recap
     where scope=p_scope and start_date=p_start and end_date=p_end and finalized_at is null order by revision desc limit 1;
   if not found then
     data:=private.ppg_monthly_recap_source(p_scope,p_start,p_end);
     if jsonb_array_length(data->'sessions')+jsonb_array_length(data->'activities')=0 then
       return jsonb_build_object('ok',false,'error','Tidak ada kegiatan untuk periode ini');
     end if;
     select coalesce(max(revision),0)+1 into rev from private.ppg_monthly_recap where scope=p_scope and start_date=p_start and end_date=p_end;
     insert into private.ppg_monthly_recap(scope,start_date,end_date,revision,source,created_by)
       values(p_scope,p_start,p_end,rev,data,actor) returning * into r;
   end if;
 elsif p_action in ('get','finalize','refresh') then
   if p_action='finalize' then
     update private.ppg_monthly_recap set finalized_by=actor,finalized_at=now()
       where scope=p_scope and id=p_id and finalized_at is null returning * into r;
   elsif p_action='refresh' then
     select * into r from private.ppg_monthly_recap where scope=p_scope and id=p_id and finalized_at is null for update;
     if not found then return jsonb_build_object('ok',false,'error','Hanya draf yang dapat diperbarui'); end if;
     data:=private.ppg_monthly_recap_source(p_scope,r.start_date,r.end_date);
     if jsonb_array_length(data->'sessions')+jsonb_array_length(data->'activities')=0 then
       return jsonb_build_object('ok',false,'error','Tidak ada kegiatan untuk periode ini');
     end if;
     update private.ppg_monthly_recap set source=data where id=r.id returning * into r;
   end if;
   if r.id is null then select * into r from private.ppg_monthly_recap where scope=p_scope and id=p_id; end if;
 else
   return jsonb_build_object('ok',false,'error','Aksi rekap tidak tersedia');
 end if;
 if r.id is null then return jsonb_build_object('ok',false,'error','Rekap tidak ditemukan'); end if;
 return jsonb_build_object('ok',true,'report',to_jsonb(r)-'created_by'-'finalized_by');
end
$$;
revoke all on function public.ppg_monthly_recap(text,text,date,date,bigint) from public,anon,authenticated;
grant execute on function public.ppg_monthly_recap(text,text,date,date,bigint) to anon,authenticated;
