create or replace function private.ppg_monthly_recap_source(p_scope text,p_start date,p_end date) returns jsonb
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
     coalesce(j.kelas_usia in ('Dewasa','Usia Nikah') and j.kelas_kbm is null and d.draft is null,false) as "unassignedOlder"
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

