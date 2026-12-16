-- Photos attached to contact messages (up to 4 per message).
-- Visitors never upload straight to storage on their own: the site's server checks every file
-- (real JPEG/PNG/WebP bytes, size, count), then asks the database for an upload ticket with the
-- server token. The ticket is a random id the browser never sees; storage accepts a file only
-- under a live, unused ticket's folder, named 0-3 with an image extension, so at most four files
-- fit and nothing can be overwritten. submit_contact_message then checks that the files exist
-- under the ticket of the same sender and spends the ticket. The bucket is private: only
-- administrators read (signed links) and delete the files.
begin;

alter table public.contact_messages add column if not exists attachment_paths text[] not null default '{}';

create or replace function public.contact_valid_attachment_paths(paths text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_ndims(paths), 1) = 1
    and cardinality(paths) <= 4
    and not exists (
      select 1 from unnest(paths) as p
      where p is null or p !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-3]\.(jpg|png|webp)$'
    );
$$;

alter table public.contact_messages drop constraint if exists contact_messages_attachment_paths_check;
alter table public.contact_messages add constraint contact_messages_attachment_paths_check
  check (public.contact_valid_attachment_paths(attachment_paths));
grant select (attachment_paths) on public.contact_messages to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contact-attachments', 'contact-attachments', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.contact_upload_tickets (
  id uuid primary key default gen_random_uuid(),
  sender_hash text not null check (sender_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists contact_upload_tickets_sender_idx on public.contact_upload_tickets (sender_hash, created_at desc);
alter table public.contact_upload_tickets enable row level security;
revoke all on public.contact_upload_tickets from public, anon, authenticated;

-- Same limits as messages: 5 per sender an hour, 300 for everybody a day.
create or replace function public.create_contact_upload_ticket(p_sender_hash text, p_token text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Contact form token required';
  end if;
  if p_sender_hash is null or p_sender_hash !~ '^[0-9a-f]{64}$' then
    raise invalid_parameter_value using message = 'Invalid sender';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.contact_upload_tickets'));
  if (select count(*) from public.contact_upload_tickets t
      where t.sender_hash = p_sender_hash and t.created_at > now() - interval '1 hour') >= 5
    or (select count(*) from public.contact_upload_tickets t where t.created_at > now() - interval '1 day') >= 300 then
    raise program_limit_exceeded using message = 'Too many uploads';
  end if;
  delete from public.contact_upload_tickets t where t.created_at < now() - interval '2 days';
  insert into public.contact_upload_tickets (sender_hash) values (p_sender_hash) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_contact_upload_ticket(text, text) from public;
grant execute on function public.create_contact_upload_ticket(text, text) to anon, authenticated;

-- Used by the storage policy below: true only for "<live unused ticket>/<0-3>.<jpg|png|webp>".
create or replace function public.contact_upload_allowed(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_name is null or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-3]\.(jpg|png|webp)$' then
    return false;
  end if;
  return exists (select 1 from public.contact_upload_tickets t
    where t.id = split_part(p_name, '/', 1)::uuid and t.used_at is null and t.created_at > now() - interval '15 minutes');
end;
$$;
revoke all on function public.contact_upload_allowed(text) from public;
grant execute on function public.contact_upload_allowed(text) to anon, authenticated;

drop policy if exists "contact attachments: ticket uploads" on storage.objects;
create policy "contact attachments: ticket uploads" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'contact-attachments' and public.contact_upload_allowed(name));

drop policy if exists "contact attachments: admin reads" on storage.objects;
create policy "contact attachments: admin reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'contact-attachments' and (select public.is_admin()));

drop policy if exists "contact attachments: admin deletes" on storage.objects;
create policy "contact attachments: admin deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'contact-attachments' and (select public.is_admin()));

drop function if exists public.submit_contact_message(text, text, text, text, text, text, text);
create or replace function public.submit_contact_message(
  p_name text, p_email text, p_phone text, p_message text, p_locale text, p_sender_hash text, p_token text default null,
  p_ticket uuid default null, p_attachments text[] default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_paths text[] := coalesce(p_attachments, '{}');
begin
  if exists (select 1 from public.contact_gate g
             where g.token_sha256 <> encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')) then
    raise insufficient_privilege using message = 'Contact form token required';
  end if;
  -- One submission at a time, so the counters below cannot be raced past.
  perform pg_advisory_xact_lock(hashtext('public.contact_messages'));
  if (select count(*) from public.contact_messages
      where sender_hash = p_sender_hash and created_at > now() - interval '1 hour') >= 5
    or (select count(*) from public.contact_messages where created_at > now() - interval '1 day') >= 300 then
    raise program_limit_exceeded using message = 'Too many messages';
  end if;
  if cardinality(v_paths) > 0 then
    if not public.contact_valid_attachment_paths(v_paths)
       or (select count(distinct p) from unnest(v_paths) p) <> cardinality(v_paths)
       or exists (select 1 from unnest(v_paths) p where split_part(p, '/', 1) <> coalesce(p_ticket::text, '')) then
      raise check_violation using message = 'Invalid attachments';
    end if;
    -- The ticket of this sender, live and unused; spent here so its files belong to one message.
    update public.contact_upload_tickets t set used_at = now()
      where t.id = p_ticket and t.sender_hash = p_sender_hash and t.used_at is null and t.created_at > now() - interval '15 minutes';
    if not found then
      raise check_violation using message = 'Invalid attachments';
    end if;
    if (select count(*) from storage.objects o where o.bucket_id = 'contact-attachments' and o.name = any (v_paths)) <> cardinality(v_paths) then
      raise check_violation using message = 'Invalid attachments';
    end if;
  end if;
  insert into public.contact_messages (name, email, phone, message, locale, sender_hash, attachment_paths)
    values (btrim(p_name), lower(btrim(p_email)), btrim(coalesce(p_phone, '')), btrim(p_message), p_locale, p_sender_hash, v_paths)
    returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_contact_message(text, text, text, text, text, text, text, uuid, text[]) from public;
grant execute on function public.submit_contact_message(text, text, text, text, text, text, text, uuid, text[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
