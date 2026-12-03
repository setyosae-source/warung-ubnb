create policy user_akses_verified_insert
on public.user_akses as restrictive for insert to public
with check (private.ubnb_business_access('users', 'insert', '{}'::jsonb));

create policy user_akses_verified_update
on public.user_akses as restrictive for update to public
using (private.ubnb_business_access('users', 'update', '{}'::jsonb))
with check (private.ubnb_business_access('users', 'update', '{}'::jsonb));

create policy user_akses_verified_delete
on public.user_akses as restrictive for delete to public
using (private.ubnb_business_access('users', 'delete', '{}'::jsonb));
