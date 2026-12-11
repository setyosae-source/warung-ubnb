-- Personal local pilot: explicit, expiring grant for a single enrolled adult.
create table private.ubaid_face_local_pilot_grant(
 token_hash text primary key,
 jamaah_did text not null references private.ubaid_face_template(jamaah_did) on delete cascade,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz
);
alter table private.ubaid_face_local_pilot_grant enable row level security;
revoke all on private.ubaid_face_local_pilot_grant from public,anon,authenticated,service_role;
create function public.ubaid_face_local_pilot_snapshot(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g private.ubaid_face_local_pilot_grant%rowtype; k text; result_ jsonb;
begin
 if coalesce(p_token,'') !~ '^[a-f0-9]{64}$' then raise exception 'Tautan pilot tidak valid';end if;
 select * into g from private.ubaid_face_local_pilot_grant where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null and expires_at>now();
 if not found then raise exception 'Izin pilot berakhir atau dicabut';end if;
 select decrypted_secret into strict k from vault.decrypted_secrets where name='ubaid_face_key_v1';
 select jsonb_build_object('ok',true,'expires_at',g.expires_at,'server_time',now(),'version',t.approved_at,'gallery',jsonb_build_array(jsonb_build_object('did',t.jamaah_did,'nama',j.nama,'kelompok',j.kelompok_nama,'template',encode(extensions.pgp_sym_decrypt_bytea(t.encrypted_template,k),'base64'))))
 into result_ from private.ubaid_face_template t join public.jamaah_desa j on j.did=t.jamaah_did where t.jamaah_did=g.jamaah_did;
 if result_ is null then raise exception 'Template tidak tersedia';end if;
 return result_;
end$$;
revoke all on function public.ubaid_face_local_pilot_snapshot(text) from public,anon,authenticated;
grant execute on function public.ubaid_face_local_pilot_snapshot(text) to service_role;
