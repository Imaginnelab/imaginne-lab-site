-- Product options (2026-12-29). Four pieces, all additive:
--   1. Two choices the administrator makes per product: the piece is made from the buyer's own
--      photo (customer_photo), and the buyer may ask for colours of their own (custom_colors).
--   2. Colours made of several tones (a vase in blue and white): cor.extra_hexes holds the tones
--      after the first (hex). A tone set is written "#0000FF+#FFFFFF" and is the same in every
--      language, so it links a colour to its photos.
--   3. photo_colors: which product photos show which colours ({ "<photo path>": ["<tone set>"] }).
--      A photo without an entry shows with every colour.
--   4. Photos sent by buyers for their order (private bucket order-photos). As with contact
--      attachments, nobody uploads straight to storage on their own: the site's server checks the
--      bytes (real JPEG/PNG/WebP, size), then takes a one-time ticket with the server token and
--      uploads as the signed-in buyer under "<buyer id>/<ticket>.<ext>". The ticket is spent at
--      once, so the browser, which learns its id only afterwards, can never add a file of its
--      own. Each buyer reads only their own folder; administrators read and delete every file.
-- Server-only functions require the server token checked by public.login_gate_ok.
begin;

-- 1 & 3. Product columns ------------------------------------------------------------------------
alter table public.products
  add column if not exists customer_photo boolean not null default false,
  add column if not exists custom_colors boolean not null default false,
  add column if not exists photo_colors jsonb not null default '{}'::jsonb;

-- Every key is one of the product's photos; every value a non-empty list of tone sets.
create or replace function public.products_valid_photo_colors(p_links jsonb, p_image text, p_extra text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_links) = 'object'
    and pg_column_size(p_links) <= 16000
    and not exists (
      select 1 from jsonb_each(p_links) as e(key, value)
      where not (e.key = p_image or e.key = any (coalesce(p_extra, '{}')))
        or jsonb_typeof(e.value) is distinct from 'array'
        or jsonb_array_length(e.value) not between 1 and 20
        or exists (select 1 from jsonb_array_elements(e.value) as t(tone)
          where jsonb_typeof(t.tone) is distinct from 'string'
            or (t.tone #>> '{}') !~ '^#[0-9A-F]{6}(\+#[0-9A-F]{6}){0,3}$')
    );
$$;
alter table public.products drop constraint if exists products_photo_colors_check;
alter table public.products add constraint products_photo_colors_check
  check (public.products_valid_photo_colors(photo_colors, image_path, extra_image_paths));

-- Same column-level grants as the other product fields: public read, administrators write (RLS).
grant select (customer_photo, custom_colors, photo_colors) on public.products to anon, authenticated;
grant insert (customer_photo, custom_colors, photo_colors), update (customer_photo, custom_colors, photo_colors)
  on public.products to authenticated;

-- 2. Colours of several tones -------------------------------------------------------------------
alter table public.cor add column if not exists extra_hexes text[] not null default '{}';
create or replace function public.cor_valid_extra_hexes(p_hex text, p_extra text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_ndims(p_extra), 1) = 1
    and cardinality(p_extra) <= 3
    and (cardinality(p_extra) = 0 or p_hex is not null)
    and not exists (select 1 from unnest(p_extra) as x(tone) where x.tone is null or x.tone !~ '^#[0-9A-F]{6}$');
$$;
alter table public.cor drop constraint if exists cor_extra_hexes_check;
alter table public.cor add constraint cor_extra_hexes_check check (public.cor_valid_extra_hexes(hex, extra_hexes));
grant insert (extra_hexes), update (extra_hexes) on public.cor to authenticated;

-- The save keeps every earlier rule and learns the new keys. A caller that does not send one of
-- the new product keys (an older build of the site) keeps the stored value instead of resetting it.
create or replace function public.save_product_with_colors(p_id uuid, p_product jsonb, p_colors jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v public.products;
  v_id uuid;
  c jsonb;
begin
  if not coalesce((select public.is_admin()), false) then
    raise insufficient_privilege using message = 'Administrator required';
  end if;
  if jsonb_typeof(p_product) is distinct from 'object' then
    raise invalid_parameter_value using message = 'Invalid product';
  end if;
  if exists (select 1 from jsonb_object_keys(p_product) k
    where not (k = any (array['name_pt', 'name_en', 'name_fr', 'name_es', 'description_pt', 'description_en', 'description_fr', 'description_es', 'price_cad_cents', 'image_path', 'extra_image_paths', 'model_path', 'model_bytes', 'is_active', 'sort_order', 'category_pt', 'category_en', 'category_fr', 'category_es', 'material_pt', 'material_en', 'material_fr', 'material_es', 'finish_pt', 'finish_en', 'finish_fr', 'finish_es', 'care_pt', 'care_en', 'care_fr', 'care_es', 'width_cm', 'height_cm', 'depth_cm', 'weight_g', 'stock_quantity', 'customer_photo', 'custom_colors', 'photo_colors']))) then
    raise invalid_parameter_value using message = 'Unsupported product column';
  end if;
  if (p_product ? 'customer_photo' and jsonb_typeof(p_product->'customer_photo') is distinct from 'boolean')
    or (p_product ? 'custom_colors' and jsonb_typeof(p_product->'custom_colors') is distinct from 'boolean')
    or (p_product ? 'photo_colors' and jsonb_typeof(p_product->'photo_colors') is distinct from 'object') then
    raise invalid_parameter_value using message = 'Invalid product options';
  end if;
  if jsonb_typeof(p_colors) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Invalid colours';
  end if;
  if jsonb_array_length(p_colors) > 60 then
    raise invalid_parameter_value using message = 'Too many colours';
  end if;
  for c in select value from jsonb_array_elements(p_colors) loop
    if jsonb_typeof(c) is distinct from 'object' then
      raise invalid_parameter_value using message = 'Invalid colour';
    end if;
    if jsonb_typeof(c->'name') is distinct from 'string'
      or jsonb_typeof(c->'locale') is distinct from 'string'
      or c->>'locale' not in ('pt', 'en', 'fr')
      or (c ? 'hex' and jsonb_typeof(c->'hex') not in ('string', 'null'))
      or (c ? 'extra_hexes' and (jsonb_typeof(c->'extra_hexes') is distinct from 'array'
        or exists (select 1 from jsonb_array_elements(c->'extra_hexes') x where jsonb_typeof(x) is distinct from 'string')))
      or exists (select 1 from jsonb_object_keys(c) k where k not in ('name', 'hex', 'locale', 'extra_hexes')) then
      raise invalid_parameter_value using message = 'Invalid colour fields';
    end if;
  end loop;
  v := jsonb_populate_record(null::public.products, p_product);
  if p_id is null then
    -- The legacy Spanish columns are required by older constraints: new products copy English.
    insert into public.products (name_pt, name_en, name_fr, name_es, description_pt, description_en, description_fr, description_es, price_cad_cents, image_path, extra_image_paths, model_path, model_bytes, is_active, sort_order, category_pt, category_en, category_fr, category_es, material_pt, material_en, material_fr, material_es, finish_pt, finish_en, finish_fr, finish_es, care_pt, care_en, care_fr, care_es, width_cm, height_cm, depth_cm, weight_g, stock_quantity, customer_photo, custom_colors, photo_colors)
      values (v.name_pt, v.name_en, coalesce(v.name_fr, ''), coalesce(nullif(btrim(v.name_es), ''), v.name_en),
        v.description_pt, v.description_en, coalesce(v.description_fr, ''), coalesce(nullif(btrim(v.description_es), ''), v.description_en),
        v.price_cad_cents, v.image_path, v.extra_image_paths, v.model_path, v.model_bytes, v.is_active, v.sort_order,
        v.category_pt, v.category_en, coalesce(v.category_fr, ''), coalesce(v.category_es, ''),
        v.material_pt, v.material_en, coalesce(v.material_fr, ''), coalesce(v.material_es, ''),
        v.finish_pt, v.finish_en, coalesce(v.finish_fr, ''), coalesce(v.finish_es, ''),
        v.care_pt, v.care_en, coalesce(v.care_fr, ''), coalesce(v.care_es, ''),
        v.width_cm, v.height_cm, v.depth_cm, v.weight_g, v.stock_quantity,
        coalesce(v.customer_photo, false), coalesce(v.custom_colors, false), coalesce(v.photo_colors, '{}'::jsonb)) returning id into v_id;
  else
    -- This row lock serializes concurrent saves of the same product and its colours.
    update public.products p set
      name_pt = v.name_pt,
      name_en = v.name_en,
      name_fr = coalesce(v.name_fr, ''),
      name_es = coalesce(nullif(btrim(v.name_es), ''), p.name_es),
      description_pt = v.description_pt,
      description_en = v.description_en,
      description_fr = coalesce(v.description_fr, ''),
      description_es = coalesce(nullif(btrim(v.description_es), ''), p.description_es),
      price_cad_cents = v.price_cad_cents,
      image_path = v.image_path,
      extra_image_paths = v.extra_image_paths,
      model_path = v.model_path,
      model_bytes = v.model_bytes,
      is_active = v.is_active,
      sort_order = v.sort_order,
      category_pt = v.category_pt,
      category_en = v.category_en,
      category_fr = coalesce(v.category_fr, ''),
      category_es = coalesce(v.category_es, p.category_es),
      material_pt = v.material_pt,
      material_en = v.material_en,
      material_fr = coalesce(v.material_fr, ''),
      material_es = coalesce(v.material_es, p.material_es),
      finish_pt = v.finish_pt,
      finish_en = v.finish_en,
      finish_fr = coalesce(v.finish_fr, ''),
      finish_es = coalesce(v.finish_es, p.finish_es),
      care_pt = v.care_pt,
      care_en = v.care_en,
      care_fr = coalesce(v.care_fr, ''),
      care_es = coalesce(v.care_es, p.care_es),
      width_cm = v.width_cm,
      height_cm = v.height_cm,
      depth_cm = v.depth_cm,
      weight_g = v.weight_g,
      stock_quantity = v.stock_quantity,
      customer_photo = case when p_product ? 'customer_photo' then v.customer_photo else p.customer_photo end,
      custom_colors = case when p_product ? 'custom_colors' then v.custom_colors else p.custom_colors end,
      -- Photos the save removed lose their links; an older caller keeps only links still valid.
      photo_colors = case when p_product ? 'photo_colors' then v.photo_colors
        else coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(p.photo_colors) as e(key, value)
          where e.key = v.image_path or e.key = any (coalesce(v.extra_image_paths, '{}'))), '{}'::jsonb) end
      where p.id = p_id returning p.id into v_id;
    if v_id is null then
      raise no_data_found using message = 'Product not found';
    end if;
  end if;

  delete from public.cor where product_id = v_id;
  insert into public.cor (product_id, name, hex, extra_hexes, locale, sort_order)
    select v_id, btrim(item->>'name'), upper(item->>'hex'),
      coalesce(array(select upper(x) from jsonb_array_elements_text(coalesce(item->'extra_hexes', '[]'::jsonb)) as t(x)), '{}'),
      item->>'locale',
      row_number() over (partition by item->>'locale' order by position)::integer - 1
    from jsonb_array_elements(p_colors) with ordinality as items(item, position);
  return v_id;
end;
$$;
revoke all on function public.save_product_with_colors(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_product_with_colors(uuid, jsonb, jsonb) to authenticated;

-- 4. Photos sent by buyers ------------------------------------------------------------------------
-- 8 MB per file: enough for a sharp print-ready photo after the browser re-encodes it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-photos', 'order-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.order_photo_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists order_photo_tickets_user_idx on public.order_photo_tickets (user_id, created_at desc);
alter table public.order_photo_tickets enable row level security;
revoke all on public.order_photo_tickets from public, anon, authenticated;

-- 40 photos per buyer an hour, 3000 for everybody a day.
create or replace function public.create_order_photo_ticket(p_token text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid;
begin
  if v_user is null then
    raise insufficient_privilege using message = 'Sign in required';
  end if;
  if not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.order_photo_tickets'));
  if (select count(*) from public.order_photo_tickets t
      where t.user_id = v_user and t.created_at > now() - interval '1 hour') >= 40
    or (select count(*) from public.order_photo_tickets t where t.created_at > now() - interval '1 day') >= 3000 then
    raise program_limit_exceeded using message = 'Too many uploads';
  end if;
  delete from public.order_photo_tickets t where t.created_at < now() - interval '2 days';
  insert into public.order_photo_tickets (user_id) values (v_user) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_order_photo_ticket(text) from public, anon;
grant execute on function public.create_order_photo_ticket(text) to authenticated;

-- Used by the storage policy below: true only for "<this buyer>/<their live, unspent ticket>.<ext>".
create or replace function public.order_photo_upload_allowed(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or p_name is null
    or p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    or split_part(p_name, '/', 1) <> v_user::text then
    return false;
  end if;
  return exists (select 1 from public.order_photo_tickets t
    where t.id = split_part(split_part(p_name, '/', 2), '.', 1)::uuid and t.user_id = v_user
      and t.used_at is null and t.created_at > now() - interval '15 minutes');
end;
$$;
revoke all on function public.order_photo_upload_allowed(text) from public, anon;
grant execute on function public.order_photo_upload_allowed(text) to authenticated;

-- Spends the ticket right after the server's upload: no second file can use it.
create or replace function public.finish_order_photo_ticket(p_ticket uuid, p_token text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.login_gate_ok(p_token) then
    raise insufficient_privilege using message = 'Server token required';
  end if;
  update public.order_photo_tickets t set used_at = now()
    where t.id = p_ticket and t.user_id = (select auth.uid()) and t.used_at is null;
  return found;
end;
$$;
revoke all on function public.finish_order_photo_ticket(uuid, text) from public, anon;
grant execute on function public.finish_order_photo_ticket(uuid, text) to authenticated;

-- How many of these files exist and belong to the caller (checked before a checkout opens).
create or replace function public.order_photos_owned(p_paths text[])
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select auth.uid()) is null or coalesce(cardinality(p_paths), 0) > 50 then 0 else (
    select count(distinct o.name)::integer from storage.objects o
    where o.bucket_id = 'order-photos' and o.name = any (p_paths)
      and split_part(o.name, '/', 1) = (select auth.uid())::text) end;
$$;
revoke all on function public.order_photos_owned(text[]) from public, anon;
grant execute on function public.order_photos_owned(text[]) to authenticated;

drop policy if exists "order photos: ticket uploads" on storage.objects;
create policy "order photos: ticket uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'order-photos' and public.order_photo_upload_allowed(name));

drop policy if exists "order photos: owner or admin reads" on storage.objects;
create policy "order photos: owner or admin reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'order-photos'
    and (split_part(name, '/', 1) = (select auth.uid())::text or (select public.is_admin())));

drop policy if exists "order photos: admin deletes" on storage.objects;
create policy "order photos: admin deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'order-photos' and (select public.is_admin()));

notify pgrst, 'reload schema';
commit;
