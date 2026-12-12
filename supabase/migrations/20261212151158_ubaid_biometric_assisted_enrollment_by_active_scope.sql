CREATE OR REPLACE FUNCTION public.ubaid_dashboard_face_service(p_action text, p_selected text, p_entry text, p_did text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_confirm text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_ text; target_ text; hdr jsonb; verified_ boolean; manage_scopes_ text[]; owner_ boolean:=false; manage_ boolean:=false; enrolled_ boolean; has_photo_ boolean; secret_ text; purpose_ text; nm text; grp text; family_ bigint; actor_group_ text; actor_adult_ boolean; target_minor_ boolean; same_family_ boolean; family_rows_ jsonb; head_ text; spouse_ text;
begin
 if coalesce(p_selected,'') !~ '^[a-f0-9]{64}$' or coalesce(p_entry,'') !~ '^[a-f0-9]{64}$' then return jsonb_build_object('ok',false,'error','Sesi Dashboard tidak valid.');end if;
 perform set_config('request.headers',jsonb_build_object('x-ubnb-ppg-session',p_selected,'x-ubnb-ppg-entry',p_entry)::text,true);
 actor_:=private.ppg_online_actor();
 if actor_ is null then return jsonb_build_object('ok',false,'error','Sesi Dashboard berakhir. Pilih nama kembali.');end if;
 if exists(select 1 from private.ubaid_dashboard_face_rollout r where r.actor_did=actor_ and not r.enabled) then return jsonb_build_object('ok',true,'available',false);end if;
 select keluarga_id,kelompok_nama,coalesce(tgl_lahir<=current_date-interval '18 years',false) into family_,actor_group_,actor_adult_ from public.jamaah_desa where did=actor_ and kelompok_nama in ('PW1','PW2','PW3','PW4') and status_sambung='Tetap' and tgl_meninggal is null;
 if not found then return jsonb_build_object('ok',false,'error','Akun tidak aktif.');end if;
 hdr:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
 select e.verified into verified_ from private.ppg_online_entry e join private.ubnb_login_lock l on l.did=e.did
 where e.token_hash=encode(extensions.digest(coalesce(hdr->>'x-ubnb-ppg-entry',''),'sha256'),'hex') and e.did=actor_ and e.verified and l.method is not null and e.lock_updated_at=l.updated_at and e.expires_at>now();
 if not coalesce(verified_,false) then
  if p_action='status' then return jsonb_build_object('ok',true,'available',true,'verified',false);end if;
  return jsonb_build_object('ok',false,'error','Verifikasi Kunci Login diperlukan untuk registrasi wajah dan foto.');
 end if;
 -- Owner and active MT/Penerobos assignments only; Desa covers PW1-PW4 for enrollment.
 owner_:=exists(select 1 from private.ubnb_pin_recovery_admin a where a.did=actor_);
 select coalesce(array_agg(distinct case when p.level='desa' then 'Desa' else p.kelompok_nama end),array[]::text[]) into manage_scopes_
 from public.ubnb_pengurus p
 where p.did=actor_ and p.aktif and ((p.level='desa' and p.dapukan in ('MT Desa','Penerobos Desa')) or (p.level='kelompok' and p.dapukan in ('MT Kelompok','Penerobos Klp') and p.kelompok_nama in ('PW1','PW2','PW3','PW4')));
 if owner_ then manage_scopes_:=array['Desa']::text[];end if;
 manage_:=cardinality(manage_scopes_)>0;
 if p_action='people' then
  if not manage_ then return jsonb_build_object('ok',false,'error','Akses pengurus UBAID diperlukan.');end if;
  if length(btrim(coalesce(p_query,'')))<2 then return jsonb_build_object('ok',true,'people','[]'::jsonb);end if;
  return jsonb_build_object('ok',true,'people',(select coalesce(jsonb_agg(x),'[]') from (select j.did,j.nama,j.kelompok_nama,exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled,(nullif(btrim(j.foto_url),'') is not null) has_photo, coalesce(j.tgl_lahir>current_date-interval '18 years',true) guardian_required, (j.tgl_lahir is not null and (j.tgl_lahir<=current_date-interval '18 years' or (actor_adult_ and family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_ and j.did<>actor_))) can_register, (owner_ or j.did=actor_ or (family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_)) can_profile from public.jamaah_desa j where j.status_sambung='Tetap' and j.tgl_meninggal is null and j.kelompok_nama in ('PW1','PW2','PW3','PW4') and ('Desa'=any(manage_scopes_) or j.kelompok_nama=any(manage_scopes_)) and position(lower(left(btrim(p_query),80)) in lower(j.nama))>0 order by j.nama limit 30) x));
 end if;
 target_:=coalesce(nullif(p_did,''),actor_);
 select exists(select 1 from public.jamaah_desa j where j.did=target_ and family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_) into same_family_;
 if target_<>actor_ and not same_family_ and not manage_ then return jsonb_build_object('ok',false,'error','Daftarkan melalui akun jamaah bersangkutan.');end if;
 select j.nama,j.kelompok_nama,coalesce(j.tgl_lahir>current_date-interval '18 years',true) into nm,grp,target_minor_ from public.jamaah_desa j where j.did=target_ and (j.status_sambung='Tetap' or (same_family_ and j.status_sambung='Pindah Sementara')) and j.tgl_meninggal is null and (target_=actor_ or same_family_ or (j.kelompok_nama in ('PW1','PW2','PW3','PW4') and ('Desa'=any(manage_scopes_) or j.kelompok_nama=any(manage_scopes_))));
 if not found then return jsonb_build_object('ok',false,'error','Jamaah tidak tersedia dalam lingkup Anda.');end if;
 select exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_),exists(select 1 from public.jamaah_desa j where j.did=target_ and nullif(btrim(j.foto_url),'') is not null) into enrolled_,has_photo_;
 if p_action='status' then
 -- Match the recorded family head, then explicit spouse override or a unique candidate.
 select h.did into head_ from public.keluarga f join public.jamaah_desa h on h.did=f.jamaah_did where f.id=family_ and h.keluarga_id=family_ and h.kelompok_nama=actor_group_;
 if head_ is null then
  select case when count(*)=1 then min(h.did) end into head_ from public.keluarga f join public.jamaah_desa h on h.keluarga_id=f.id and lower(btrim(h.nama))=lower(btrim(f.nama_kk)) where f.id=family_ and h.kelompok_nama=actor_group_;
 end if;
 select case when count(distinct case when o.suami_did=head_ then o.istri_did else o.suami_did end)=1 then min(case when o.suami_did=head_ then o.istri_did else o.suami_did end) end into spouse_ from private.jamaah_spouse_override o where o.aktif and (o.suami_did=head_ or o.istri_did=head_);
 if spouse_ is null then
  select case when count(*)=1 then min(j.did) end into spouse_ from public.jamaah_desa j join public.jamaah_desa h on h.did=head_ where j.keluarga_id=family_ and j.kelompok_nama=actor_group_ and j.did<>head_ and j.status_sambung in ('Tetap','Pindah Sementara') and j.tgl_meninggal is null and j.status_nikah='Menikah' and h.status_nikah='Menikah' and j.jenis_kelamin<>h.jenis_kelamin;
 end if;
 select coalesce(jsonb_agg(to_jsonb(x)-'sort_rank'-'sort_age' order by x.sort_rank,x.sort_age nulls last,x.nama,x.did),'[]'::jsonb) into family_rows_ from (
 select j.did,j.nama,j.kelompok_nama,(j.did=actor_) is_self, j.status_sambung,case when j.did=head_ then 'Kepala keluarga' when j.did=spouse_ then 'Pendamping' else null end as family_role,case when j.did=head_ then 0 when j.did=spouse_ then 1 else 2 end as sort_rank,j.tgl_lahir as sort_age,
 exists(select 1 from private.ubaid_face_template t where t.jamaah_did=j.did) enrolled,
 nullif(btrim(j.foto_url),'') is not null has_photo,
 coalesce(j.tgl_lahir>current_date-interval '18 years',true) guardian_required,
 (j.tgl_lahir is not null and (j.tgl_lahir<=current_date-interval '18 years' or actor_adult_)) can_register
 from public.jamaah_desa j where j.status_sambung in ('Tetap','Pindah Sementara') and j.tgl_meninggal is null and (j.did=actor_ or (family_ is not null and j.keluarga_id=family_ and j.kelompok_nama=actor_group_))) x;
 return jsonb_build_object('ok',true,'available',true,'verified',true,'nama',nm,'kelompok',grp,'enrolled',enrolled_,'has_photo',has_photo_,'can_manage',manage_,'manage_scopes',to_jsonb(manage_scopes_),'family',family_rows_);
 end if;
 if p_action='profile' and target_<>actor_ and not same_family_ and not owner_ then return jsonb_build_object('ok',false,'error','Akses bantuan pengurus hanya untuk registrasi biometrik wajah.');end if;
 if p_action not in ('register','replace','profile') or p_confirm is distinct from 'yes' then return jsonb_build_object('ok',false,'error','Konfirmasi registrasi diperlukan.');end if;
 perform pg_advisory_xact_lock(hashtextextended('ubaid-face:'||target_,0));
 select exists(select 1 from private.ubaid_face_template t where t.jamaah_did=target_) into enrolled_;
 if p_action='register' and enrolled_ then return jsonb_build_object('ok',false,'error','Wajah sudah terdaftar. Pilih ubah wajah.');end if;
 if p_action='replace' and not enrolled_ then return jsonb_build_object('ok',false,'error','Daftarkan wajah terlebih dahulu.');end if;
 if exists(select 1 from private.ubaid_face_invite i where i.jamaah_did=target_ and i.status='pending') then return jsonb_build_object('ok',false,'error','Pendaftaran sebelumnya masih menunggu penanganan pengurus.');end if;
 if target_minor_ and not (same_family_ and actor_adult_ and target_<>actor_ and exists(select 1 from public.jamaah_desa j where j.did=target_ and j.tgl_lahir is not null)) then return jsonb_build_object('ok',false,'error','Untuk anak, orang tua atau wali dewasa dalam keluarga harus login dan mendampingi.');end if;
 purpose_:=case when p_action='profile' then 'profile' else 'face' end;
 update private.ubaid_face_invite set status='revoked',reviewed_at=now(),reviewed_by='dashboard:'||actor_ where jamaah_did=target_ and status='invited';
 secret_:=encode(extensions.gen_random_bytes(32),'hex');
 insert into private.ubaid_face_invite(jamaah_did,token_hash,created_by,purpose,guardian_did) values(target_,encode(extensions.digest(secret_,'sha256'),'hex'),'dashboard:'||actor_,purpose_,case when target_minor_ then actor_ else null end);
 return jsonb_build_object('ok',true,'invite_token',secret_,'purpose',purpose_);
end $function$
;
