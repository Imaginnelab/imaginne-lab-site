-- Read-only security invariants of the live database (audit 2026-12-12). Every row returned is
-- a violation; an empty result is a pass. Run it through the Supabase SQL editor or the
-- management API's query endpoint. It only reads catalogs: it never changes anything.
with
public_tables as (
  select c.oid, c.relname, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
),
violations(check_name, detail) as (
  -- SEC-043 BOLA: every public table has row level security.
  select 'SEC-043 table without RLS', relname::text from public_tables where not relrowsecurity
  union all
  -- SEC-045 / SEC-047: nobody but the owner can make an account an administrator.
  select 'SEC-047 is_admin writable by ' || r, 'public.users.is_admin'
  from unnest(array['anon', 'authenticated']) r
  where has_column_privilege(r, 'public.users', 'is_admin', 'UPDATE') or has_column_privilege(r, 'public.users', 'is_admin', 'INSERT')
  union all
  -- SEC-045 / SEC-126: the sender hash of contact messages is never readable.
  select 'SEC-045 sender_hash readable by ' || r, 'public.contact_messages.sender_hash'
  from unnest(array['anon', 'authenticated']) r
  where has_column_privilege(r, 'public.contact_messages', 'sender_hash', 'SELECT')
  union all
  -- SEC-046 / SEC-048: anonymous visitors cannot write any public table directly.
  select 'SEC-046 anon can ' || p, t.relname::text
  from public_tables t cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
  where has_table_privilege('anon', t.oid, p)
  union all
  -- SEC-139: the admin audit trail is append-only through log_admin_action, and the
  -- internal store tables are reachable only through their functions.
  select 'SEC-139 ' || r || ' can ' || p || ' ' || tbl, tbl
  from unnest(array['anon', 'authenticated']) r
  cross join unnest(array['public.admin_audit', 'public.security_events', 'public.stock_reservations', 'public.fulfilled_orders', 'public.order_locks', 'public.login_failures', 'public.contact_gate']) tbl
  cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
  where to_regclass(tbl) is not null and has_table_privilege(r, tbl, p)
  union all
  select 'SEC-139 anon can read ' || tbl, tbl
  from unnest(array['public.admin_audit', 'public.security_events', 'public.stock_reservations', 'public.fulfilled_orders', 'public.order_locks', 'public.login_failures', 'public.contact_gate']) tbl
  where to_regclass(tbl) is not null and has_table_privilege('anon', tbl, 'SELECT')
  union all
  -- SEC-047 / SEC-114: every SECURITY DEFINER function pins search_path.
  select 'SEC-047 definer without search_path', p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')
  union all
  -- SEC-047: internal functions are not callable by visitors or accounts.
  select 'SEC-047 internal function executable by ' || r, f
  from unnest(array['anon', 'authenticated']) r
  cross join unnest(array['public.login_gate_ok(text)', 'public.rls_auto_enable()', 'public.imaginelab_sync_auth_user()', 'public.store_items(jsonb)']) f
  where to_regprocedure(f) is not null and has_function_privilege(r, f, 'EXECUTE')
  union all
  -- SEC-008 / SEC-134: administrator checks require the second factor (aal2) whenever the
  -- admin_mfa_required setting is on (and when it cannot be read); it changes only through
  -- set_admin_mfa_required, which is audited and closed to visitors.
  select 'SEC-008 is_admin() does not honour the aal2 setting', 'public.is_admin()'
  where to_regprocedure('public.is_admin()') is null
     or pg_get_functiondef('public.is_admin()'::regprocedure) not like '%aal2%'
     or pg_get_functiondef('public.is_admin()'::regprocedure) not like '%admin_mfa_required%'
  union all
  select 'SEC-008 admin_mfa_required writable by ' || r, 'public.site_settings.admin_mfa_required'
  from unnest(array['anon', 'authenticated']) r
  where has_column_privilege(r, 'public.site_settings', 'admin_mfa_required', 'UPDATE')
     or has_column_privilege(r, 'public.site_settings', 'admin_mfa_required', 'INSERT')
  union all
  select 'SEC-008 set_admin_mfa_required missing or executable by anon', 'public.set_admin_mfa_required(boolean)'
  where to_regprocedure('public.set_admin_mfa_required(boolean)') is null
     or has_function_privilege('anon', 'public.set_admin_mfa_required(boolean)', 'EXECUTE')
  union all
  -- SEC-058 / SEC-089 / SEC-093 / SEC-099: public buckets hold only product media, with a
  -- positive type list (no SVG, HTML or scripts) and a size limit of at most 15 MB.
  select 'SEC-089 public bucket without a safe type list', b.id
  from storage.buckets b
  where b.public and (b.allowed_mime_types is null
    or exists (select 1 from unnest(b.allowed_mime_types) m where m !~ '^(image/(jpeg|png|webp)|model/gltf-binary)$'))
  union all
  select 'SEC-099 public bucket without a size limit of 15 MB or less', b.id
  from storage.buckets b
  where b.public and (b.file_size_limit is null or b.file_size_limit > 15 * 1024 * 1024)
  union all
  -- SEC-058: writes to storage are for administrators only.
  select 'SEC-058 storage write policy not limited to admins', pol.polname::text
  from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'storage' and c.relname = 'objects' and pol.polcmd in ('a', 'w', 'd', '*')
    and coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') not like '%is_admin()%'
  union all
  -- SEC-056: no shared or default administrator accounts (named people only, at most 3).
  select 'SEC-056 unexpected number of administrators', count(*)::text
  from public.users where is_admin having count(*) > 3
)
select check_name, detail from violations order by 1, 2;
