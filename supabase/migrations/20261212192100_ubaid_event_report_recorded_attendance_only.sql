CREATE OR REPLACE FUNCTION public.ubaid_attendance_v2(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a text; sc text:=p_data->>'scope'; sl text; sk text; k public.ubnb_kegiatan%rowtype; today date:=(now() at time zone 'Asia/Jakarta')::date; nm text; eid bigint; master_ bigint; g uuid; secret text; out_ jsonb; role_scopes jsonb; ehash text; emp text;
begin
 a:=private.ppg_online_actor();
 ehash:=encode(extensions.digest(coalesce((coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb)->>'x-ubnb-ppg-entry',''),'sha256'),'hex');
 if a is null or not exists(select 1 from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did where e.did=a and e.token_hash=ehash and e.verified and e.expires_at>now() and l.method is not null and l.updated_at=e.lock_updated_at) then return jsonb_build_object('ok',false,'error','Login Dashboard Kelompok terverifikasi diperlukan');end if;
 select coalesce(jsonb_agg(s.scope order by s.scope),'[]') into role_scopes from private.ubaid_attendance_v2_scopes(a)s where s.scope in ('Desa','PW1','PW2','PW3','PW4');
 if p_action='access' then return jsonb_build_object('ok',true,'scopes',role_scopes,'pilot',jsonb_array_length(role_scopes)>0,'ppg',exists(select 1 from public.jamaah_desa j join lateral private.ppg_review_class_options(a) o on o.scope=j.kelompok_nama where j.did=a and j.kelompok_nama in ('PW1','PW2','PW3','PW4') and j.status_sambung='Tetap' and j.tgl_meninggal is null));end if;
 if sc is null or not (role_scopes ? sc) then return jsonb_build_object('ok',false,'error','Lingkup acara tidak diizinkan');end if; sl:=case when sc='Desa' then 'desa' else 'kelompok' end; sk:=case when sc='Desa' then null else sc end;
 if p_action='list' then
 select coalesce(jsonb_agg(x order by x.tanggal desc,x.id desc),'[]') into out_ from (select k0.id,k0.acara_nama,k0.tanggal,k0.status, v.opened_at, j.nama opened_by, (select count(*) from private.ubaid_attendance_v2_device d where d.event_id=k0.id and d.released_at is null) devices, (select count(*) from public.ubnb_kegiatan_hadir h where h.kegiatan_id=k0.id and h.status_hadir in ('hadir','izin','sakit')) recorded,(select count(*) from public.ubnb_kegiatan_hadir h where h.kegiatan_id=k0.id and h.status_hadir='hadir') hadir from public.ubnb_kegiatan k0 left join private.ubaid_attendance_v2_session v on v.event_id=k0.id left join public.jamaah_desa j on j.did=v.opened_by where k0.scope_level=sl and k0.scope_kelompok is not distinct from sk and k0.status in ('aktif','draft','selesai') and (k0.tanggal>=today-90 or k0.status='aktif') order by k0.tanggal desc,k0.id desc limit 100)x;
 return jsonb_build_object('ok',true,'events',out_,'masters',(select coalesce(jsonb_agg(m.nama order by m.nama),'[]') from public.ubnb_acara_master m where m.scope_level=sl and m.scope_kelompok is not distinct from sk and m.aktif));
 end if;
 if p_action='new' then
 if p_data->>'confirm' is distinct from 'supervised' then return jsonb_build_object('ok',false,'error','Konfirmasi pengawasan diperlukan');end if;
 nm:=btrim(coalesce(p_data->>'name',''));if length(nm) not between 3 and 100 then return jsonb_build_object('ok',false,'error','Nama acara 3–100 karakter');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubaid:v2:'||sc||':'||today||':'||lower(nm),0));
 select id into eid from public.ubnb_kegiatan where scope_level=sl and scope_kelompok is not distinct from sk and tanggal=today and lower(acara_nama)=lower(nm) and status in ('aktif','draft') order by id limit 1;
 if eid is null then
 select m.id into master_ from public.ubnb_acara_master m where m.scope_level=sl and m.scope_kelompok is not distinct from sk and lower(m.nama)=lower(nm) order by m.id limit 1;
 if master_ is null then insert into public.ubnb_acara_master(kelompok,scope_level,scope_kelompok,nama,aktif,created_by) values(sk,sl,sk,nm,true,a) returning id into master_;end if;
 insert into public.ubnb_kegiatan(acara_id,acara_nama,kelompok,scope_level,scope_kelompok,tanggal,waktu,status,mode,created_by,participants_generated_at,peserta_wajib_count) values(master_,nm,sk,sl,sk,today,(now() at time zone 'Asia/Jakarta')::time,'aktif',array['manual','terminal'],a,now(),0) returning id into eid;
 insert into public.ubnb_kegiatan_hadir(kegiatan_id,jamaah_did,jamaah_nama,jamaah_kk,status_hadir,input_by,input_via) select eid,j.did,j.nama,j.nama_kk,'tidak_hadir',a,'manual' from public.jamaah_desa j where j.kelompok_nama in ('PW1','PW2','PW3','PW4') and (sk is null or j.kelompok_nama=sk) and j.status_sambung='Tetap' and j.tgl_meninggal is null;
 update public.ubnb_kegiatan set peserta_wajib_count=(select count(*) from public.ubnb_kegiatan_hadir where kegiatan_id=eid) where id=eid;
 update public.ubnb_acara_master set last_used_at=now(),updated_at=now() where id=master_;
 end if;
 else
 if coalesce(p_data->>'id','') !~ '^[0-9]{1,18}$' then return jsonb_build_object('ok',false,'error','Acara tidak valid');end if;
 eid:=(p_data->>'id')::bigint;
 end if;
 select * into k from public.ubnb_kegiatan where id=eid and scope_level=sl and scope_kelompok is not distinct from sk for update;
 if not found then return jsonb_build_object('ok',false,'error','Acara di luar lingkup');end if;
 if p_action='detail' then
 return jsonb_build_object('ok',true,'name',k.acara_nama,'status',k.status,'people',(select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'nama',h.jamaah_nama,'status',h.status_hadir) order by h.jamaah_nama),'[]') from public.ubnb_kegiatan_hadir h where h.kegiatan_id=k.id and h.status_hadir in ('hadir','izin','sakit')));
 end if;
 if p_action='manual' then
 if k.status<>'aktif' or k.tanggal<>today or coalesce(p_data->>'status','') not in ('hadir','izin','sakit','tidak_hadir') then return jsonb_build_object('ok',false,'error','Status atau sesi tidak valid');end if;
 update public.ubnb_kegiatan_hadir set status_hadir=p_data->>'status',hadir_at=case when p_data->>'status'='hadir' then now() else null end,input_by=a,input_via='manual',updated_at=now() where kegiatan_id=k.id and id=(p_data->>'person')::bigint;
 return jsonb_build_object('ok',found);
 end if;
 if p_action='close' then
 if k.status<>'aktif' or not exists(select 1 from private.ubaid_attendance_v2_session where event_id=k.id) then return jsonb_build_object('ok',false,'error','Sesi tidak aktif');end if;
 if exists(select 1 from private.ubaid_attendance_v2_device where event_id=k.id and released_at is null) then return jsonb_build_object('ok',false,'error','Masih ada terminal. Selesaikan dan sinkronkan semua terminal dahulu.');end if;
 if exists(select 1 from private.ubaid_face_terminal_grant where event_id=k.id and official and revoked_at is null and sync_until>now()) then return jsonb_build_object('ok',false,'error','Masih ada izin terminal lama yang perlu dituntaskan');end if;
 out_:=private.dk_build_kegiatan_rekap(k.id); select nama into emp from public.jamaah_desa where did=a;
 update public.ubnb_kegiatan set status='selesai',absen_public=false,closed_at=now(),closed_by=emp,final_rekap=coalesce(out_->'rekap','{}'::jsonb)||jsonb_build_object('closed_at',now(),'closed_by',emp),final_peserta=coalesce(out_->'peserta','[]'::jsonb),updated_at=now() where id=k.id;
 return jsonb_build_object('ok',true);
 end if;
 if p_action not in ('new','join') or k.tanggal<>today or k.status not in ('aktif','draft') or p_data->>'confirm' is distinct from 'supervised' then return jsonb_build_object('ok',false,'error','Pilih sesi hari ini dan konfirmasi pengawasan');end if;
 if not exists(select 1 from public.ubnb_kegiatan_hadir where kegiatan_id=k.id) then return jsonb_build_object('ok',false,'error','Daftar sasaran acara belum tersedia');end if;
 update public.ubnb_kegiatan set status='aktif',mode=case when 'terminal'=any(mode) then mode else array_append(coalesce(mode,array['manual']::text[]),'terminal') end,updated_at=now() where id=k.id;
 insert into private.ubaid_attendance_v2_session(event_id,opened_by) values(k.id,a) on conflict do nothing;
 secret:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ubaid_face_terminal_grant(token_hash,kelompok_scope,event_id,official,v2_actor) values(encode(extensions.digest(secret,'sha256'),'hex'),sk,k.id,true,a) returning id into g;
 insert into private.ubaid_attendance_v2_device(grant_id,actor_did,event_id,scope,entry_hash) values(g,a,k.id,sc,ehash);
 return jsonb_build_object('ok',true,'grant',secret,'event_id',k.id);
end $function$
;
