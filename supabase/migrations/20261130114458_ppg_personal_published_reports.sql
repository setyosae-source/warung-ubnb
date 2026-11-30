create or replace function private.raport_v2_personal_snapshot(p_did text,p_start date,p_end date) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('start',p_start,'end',p_end,'group',j.kelompok_nama,'name',j.nama,'sym',false,'personal',true,
 'parents',jsonb_build_array(jsonb_build_object('name',j.nama,'events',private.raport_v2_parent(j.did,p_start,p_end))),'children','[]'::jsonb)
 from public.jamaah_desa j where j.did=p_did and j.status_sambung='Tetap' and j.tgl_meninggal is null;
$$;
revoke all on function private.raport_v2_personal_snapshot(text,date,date) from public,anon,authenticated;

create or replace function public.raport_v2_publish(p_did text,p_grant text,p_scope text,p_start date,p_end date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare profile jsonb; g text; pub bigint; c record; snap jsonb; n integer:=0; pn integer:=0;
begin
 if not coalesce(private.ubnb_login_grant_valid(p_did,p_grant),false) then return jsonb_build_object('ok',false,'error','Verifikasi pengurus diperlukan');end if;
 profile:=public.dashboard_pengurus_profile(p_did);
 if not coalesce((profile->>'ok')::boolean,false) or p_scope is null or p_scope not in ('Desa','PW1','PW2','PW3','PW4') or (profile->>'scope' is distinct from 'Desa' and profile->>'scope' is distinct from p_scope) then return jsonb_build_object('ok',false,'error','Tidak berhak menerbitkan');end if;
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

create or replace function public.ppg_online_personal_report(p_month text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a text:=private.ppg_online_actor(); d1 date; d2 date; person public.jamaah_desa%rowtype; snap jsonb;
begin
 if a is null then return jsonb_build_object('ok',false,'error','Masuk PPG terlebih dahulu');end if;
 if p_month is null or p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok',false,'error','Bulan tidak valid');end if;
 begin d1:=(p_month||'-01')::date;exception when others then return jsonb_build_object('ok',false,'error','Bulan tidak valid');end;
 if d1>date_trunc('month',now() at time zone 'Asia/Jakarta')::date then return jsonb_build_object('ok',false,'error','Bulan belum berjalan');end if;
 d2:=least((d1+interval '1 month - 1 day')::date,(now() at time zone 'Asia/Jakarta')::date);
 select * into person from public.jamaah_desa where did=a;
 if not found then return jsonb_build_object('ok',false,'error','Akun tidak ditemukan');end if;
 select d.snapshot into snap from private.raport_v2_document d join private.raport_v2_publication p on p.id=d.publication_id
 where d.subject_key='P:'||a and p.scope=person.kelompok_nama and p.start_date<=d2 and p.end_date>=d1 order by p.id desc limit 1;
 return jsonb_build_object('ok',true,'did',a,'name',person.nama,'group',person.kelompok_nama,'start',d1,'end',d2,'events',private.raport_v2_parent(a,d1,d2),'snapshot',snap);
end $$;
revoke all on function public.raport_v2_publish(text,text,text,date,date),public.ppg_online_personal_report(text) from public,anon,authenticated;
grant execute on function public.raport_v2_publish(text,text,text,date,date),public.ppg_online_personal_report(text) to anon,authenticated;
