create table if not exists private.ubaid_face_smile_backfill_log (
 jamaah_did text not null,
 before_hash text not null,
 before_encrypted_template bytea not null,
 before_sample_count smallint not null,
 before_approved_at timestamptz,
 before_approved_by text,
 source_photo_url text not null,
 validation jsonb not null,
 after_hash text not null,
 processed_at timestamptz not null default now(),
 primary key (jamaah_did,before_hash)
);
alter table private.ubaid_face_smile_backfill_log enable row level security;
revoke all on private.ubaid_face_smile_backfill_log from public,anon,authenticated;
