-- Messages sent with the contact form on the home page. Visitors never read or change the
-- table: they can only call submit_contact_message, which validates every field and limits
-- how many messages one sender (and everybody together) may send. Administrators read,
-- mark as handled and delete through RLS.
begin;

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120 and btrim(name) <> ''),
  email text not null check (char_length(email) between 3 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone text not null default '' check (char_length(phone) <= 40),
  message text not null check (char_length(message) between 1 and 4000 and btrim(message) <> ''),
  locale text not null check (locale in ('pt', 'en', 'fr')),
  -- SHA-256 of the sender's network address, computed by the server: used only for rate limits.
  sender_hash text not null check (sender_hash ~ '^[0-9a-f]{64}$'),
  handled boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc, id);
create index if not exists contact_messages_sender_idx on public.contact_messages (sender_hash, created_at desc);

alter table public.contact_messages enable row level security;
revoke all on public.contact_messages from public, anon, authenticated;
-- sender_hash is never readable through the API, not even by administrators.
grant select (id, name, email, phone, message, locale, handled, created_at), delete on public.contact_messages to authenticated;
grant update (handled) on public.contact_messages to authenticated;

drop policy if exists "contact: admin reads" on public.contact_messages;
drop policy if exists "contact: admin updates" on public.contact_messages;
drop policy if exists "contact: admin deletes" on public.contact_messages;
create policy "contact: admin reads" on public.contact_messages for select to authenticated
  using ((select public.is_admin()));
create policy "contact: admin updates" on public.contact_messages for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "contact: admin deletes" on public.contact_messages for delete to authenticated
  using ((select public.is_admin()));

-- The publishable key is public, so anyone could call the function below directly and send any
-- sender_hash, skipping the per-sender limit. Once a row exists here, the function only accepts
-- calls that carry the matching token, which only the site's server knows (CONTACT_SUBMIT_TOKEN).
-- Nobody reads this table through the API: no grants, RLS on, no policies. Set it with:
--   insert into public.contact_gate (id, token_sha256) values (true, encode(sha256(convert_to('<token>', 'UTF8')), 'hex'))
--   on conflict (id) do update set token_sha256 = excluded.token_sha256;
create table if not exists public.contact_gate (
  id boolean primary key default true check (id),
  token_sha256 text not null check (token_sha256 ~ '^[0-9a-f]{64}$')
);
alter table public.contact_gate enable row level security;
revoke all on public.contact_gate from public, anon, authenticated;

drop function if exists public.submit_contact_message(text, text, text, text, text, text);
create or replace function public.submit_contact_message(
  p_name text, p_email text, p_phone text, p_message text, p_locale text, p_sender_hash text, p_token text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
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
  insert into public.contact_messages (name, email, phone, message, locale, sender_hash)
    values (btrim(p_name), lower(btrim(p_email)), btrim(coalesce(p_phone, '')), btrim(p_message), p_locale, p_sender_hash)
    returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.submit_contact_message(text, text, text, text, text, text, text) from public;
grant execute on function public.submit_contact_message(text, text, text, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
