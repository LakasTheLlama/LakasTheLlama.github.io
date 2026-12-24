-- =============================================================================
--  Central Coast Volleyball Club (CCVC) website - database schema
-- =============================================================================
--  Run this whole file once in Supabase: Dashboard -> SQL Editor -> New query
--  -> paste -> Run. It is safe to re-run: tables use IF NOT EXISTS, functions
--  and policies are replaced, and seed rows are only added when a table is empty.
--
--  What lives where
--  ----------------
--  Content that goes through Draft -> Publish (page text, layout, theme, ticker,
--  footer, socials):
--    settings          the PUBLISHED site-wide settings (one row, JSON)
--    pages             the PUBLISHED sections of each page (JSON list of blocks)
--    drafts            work in progress from the editor (admins only)
--    publish_history   a snapshot of every publish, for "restore" (admins only)
--
--  Day-to-day data that goes live as soon as it is saved:
--    schedule_sessions, schedule_exceptions   the weekly timetable
--    competitions, draw_rounds, draw_fixtures the draws and scores
--    sponsors, committee_members, products    simple lists
--
--  Things the public can SEND but never READ:
--    orders            merch requests
--    contact_messages  contact form messages
--
--  Security model (Row Level Security is on for every table):
--    * Anyone can read published / visible content.
--    * Anyone can insert an order or a contact message (with checks), but can't
--      read them back.
--    * Only signed-in users whose email is in `admins` can change anything.
--
--  All dates and times are Central Coast local time (Australia/Sydney), stored
--  as plain `date` and `time` values so daylight saving needs no conversions.
-- =============================================================================

create extension if not exists pgcrypto;   -- gen_random_uuid()

-- -----------------------------------------------------------------------------
-- 1. Helpers
-- -----------------------------------------------------------------------------

-- "Today" on the Central Coast (the database itself runs in UTC).
create or replace function public.sydney_today()
returns date language sql stable
as $$ select (now() at time zone 'Australia/Sydney')::date $$;

-- Keeps updated_at current on every UPDATE.
create or replace function public.touch_updated_at()
returns trigger language plpgsql
as $$ begin new.updated_at := now(); return new; end $$;

-- -----------------------------------------------------------------------------
-- 2. Admins and the is_admin() check used by every write policy
-- -----------------------------------------------------------------------------

create table if not exists public.admins (
  email      text primary key check (email = lower(email) and email like '%_@_%'),
  name       text,
  added_at   timestamptz not null default now()
);
alter table public.admins enable row level security;

-- True when the signed-in user's email is on the admin list.
-- SECURITY DEFINER so it can read `admins` even though the caller can't.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.admins a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;

drop policy if exists "admins: admins read"   on public.admins;
drop policy if exists "admins: admins add"    on public.admins;
drop policy if exists "admins: admins remove" on public.admins;
create policy "admins: admins read"   on public.admins for select to authenticated using (public.is_admin());
create policy "admins: admins add"    on public.admins for insert to authenticated with check (public.is_admin());
create policy "admins: admins remove" on public.admins for delete to authenticated using (public.is_admin());

-- Never allow the last admin to be removed (that would lock everyone out).
create or replace function public.keep_one_admin()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if (select count(*) from public.admins) <= 1 then
    raise exception 'You can''t remove the last admin.' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists keep_one_admin on public.admins;
create trigger keep_one_admin before delete on public.admins
  for each row execute function public.keep_one_admin();

-- Supabase Auth hook: refuse to create a login for anyone not on the list.
-- Turn it on in Dashboard -> Authentication -> Hooks -> "Before User Created"
-- -> Postgres function -> public.hook_before_user_created (see README-SETUP.md).
-- Even without the hook, non-admins can sign in but can't change anything.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
begin
  if exists (select 1 from public.admins
             where email = lower(coalesce(event -> 'user' ->> 'email', ''))) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message',   'This email is not on the CCVC admin list.'));
end $$;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Published content: settings + pages
-- -----------------------------------------------------------------------------

create table if not exists public.settings (
  id          smallint primary key default 1 check (id = 1),   -- exactly one row
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists public.pages (
  slug        text primary key check (slug ~ '^[a-z0-9-]{1,40}$'),
  title       text not null check (char_length(title) between 1 and 80),
  blocks      jsonb not null default '[]'::jsonb check (jsonb_typeof(blocks) = 'array'),
  sort        int not null default 0,
  updated_at  timestamptz not null default now()
);

-- Work in progress from the visual editor. key = 'settings' or 'page:<slug>'.
create table if not exists public.drafts (
  key         text primary key check (key = 'settings' or key ~ '^page:[a-z0-9-]{1,40}$'),
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.publish_history (
  id            bigint generated always as identity primary key,
  snapshot      jsonb not null,           -- { settings: {...}, pages: { slug: {title, blocks} } }
  note          text,
  published_at  timestamptz not null default now(),
  published_by  text
);

-- -----------------------------------------------------------------------------
-- 4. Lists managed from simple admin screens (live on save)
-- -----------------------------------------------------------------------------

create table if not exists public.committee_members (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 80),
  role        text not null default '' check (char_length(role) <= 80),
  phone       text not null default '' check (char_length(phone) <= 30),
  email       text not null default '' check (char_length(email) <= 120),
  photo_url   text not null default '',
  photo_alt   text not null default '',
  sort        int not null default 0,
  is_visible  boolean not null default true,
  updated_at  timestamptz not null default now()
);

create table if not exists public.sponsors (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 80),
  logo_url     text not null default '',
  logo_alt     text not null default '',
  website_url  text not null default '',
  sort         int not null default 0,
  is_visible   boolean not null default true,
  updated_at   timestamptz not null default now()
);

create table if not exists public.products (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (char_length(name) between 1 and 80),
  category            text not null default '' check (char_length(category) <= 40),
  description         text not null default '' check (char_length(description) <= 600),
  member_price_cents  int  not null check (member_price_cents >= 0),
  public_price_cents  int  not null check (public_price_cents >= 0),
  sizes               text[] not null default '{}',     -- empty = one size
  image_url           text not null default '',
  image_alt           text not null default '',
  in_stock            boolean not null default true,
  is_visible          boolean not null default true,
  sort                int not null default 0,
  updated_at          timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 5. Weekly schedule
-- -----------------------------------------------------------------------------
--  A session is either:
--    kind = 'weekly'  repeats every week on `weekday` (1 = Mon ... 7 = Sun) from
--                     start_date until end_date (blank end_date = no end)
--    kind = 'once'    a one-off event on start_date
--  One week can be cancelled or changed with a row in schedule_exceptions,
--  without touching the recurring session.

create table if not exists public.schedule_sessions (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 80),
  division     text not null default '' check (char_length(division) <= 60),
  venue        text not null default '' check (char_length(venue) <= 120),
  description  text not null default '' check (char_length(description) <= 600),
  colour       text not null default '#1E4FD8' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  kind         text not null default 'weekly' check (kind in ('weekly', 'once')),
  weekday      smallint check (weekday between 1 and 7),
  start_date   date not null default public.sydney_today(),
  end_date     date,
  start_time   time not null,
  end_time     time not null,
  link_url     text not null default '',
  is_visible   boolean not null default true,
  updated_at   timestamptz not null default now(),
  constraint weekly_needs_weekday check (kind = 'once' or weekday is not null),
  constraint ends_after_start     check (end_time > start_time),
  constraint end_date_after_start check (end_date is null or end_date >= start_date)
);

create table if not exists public.schedule_exceptions (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.schedule_sessions(id) on delete cascade,
  on_date     date not null,
  cancelled   boolean not null default true,
  -- Optional one-week changes (blank = use the session's normal value)
  start_time  time,
  end_time    time,
  venue       text,
  note        text not null default '' check (char_length(note) <= 200),
  updated_at  timestamptz not null default now(),
  unique (session_id, on_date)
);
create index if not exists schedule_exceptions_date_idx on public.schedule_exceptions (on_date);

-- -----------------------------------------------------------------------------
-- 6. Draws
-- -----------------------------------------------------------------------------
--  competitions   e.g. "Social Comp" (our own, courts grid) or "SVL Men's Div 2"
--                 (an outside league we play in, shown as a list)
--  draw_rounds    one per week/round, with the date it's played
--  draw_fixtures  one row per game

create table if not exists public.competitions (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9-]{1,40}$'),
  name          text not null check (char_length(name) between 1 and 80),
  layout        text not null default 'courts' check (layout in ('courts', 'list')),
  venue         text not null default '',
  external_url  text not null default '',   -- e.g. the Volleyball NSW team page
  has_duty      boolean not null default true,
  sort          int not null default 0,
  is_active     boolean not null default true,
  updated_at    timestamptz not null default now()
);

create table if not exists public.draw_rounds (
  id              uuid primary key default gen_random_uuid(),
  competition_id  uuid not null references public.competitions(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  play_date       date not null,
  notes           text not null default '' check (char_length(notes) <= 300),
  updated_at      timestamptz not null default now()
);
create index if not exists draw_rounds_comp_date_idx on public.draw_rounds (competition_id, play_date);

create table if not exists public.draw_fixtures (
  id           uuid primary key default gen_random_uuid(),
  round_id     uuid not null references public.draw_rounds(id) on delete cascade,
  start_time   time,
  court        text not null default '' check (char_length(court) <= 60),
  team_a       text not null default '' check (char_length(team_a) <= 60),
  team_b       text not null default '' check (char_length(team_b) <= 60),
  duty_team    text not null default '' check (char_length(duty_team) <= 60),
  score_a      smallint check (score_a >= 0),
  score_b      smallint check (score_b >= 0),
  result_note  text not null default '' check (char_length(result_note) <= 80), -- e.g. "25-18, 25-21" or "Forfeit"
  sort         int not null default 0,
  updated_at   timestamptz not null default now()
);
create index if not exists draw_fixtures_round_idx on public.draw_fixtures (round_id, sort);

-- -----------------------------------------------------------------------------
-- 7. Things the public sends: merch orders and contact messages
-- -----------------------------------------------------------------------------

create table if not exists public.orders (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  product_id        uuid references public.products(id) on delete set null,
  product_name      text not null default '',     -- copied from the product when ordered
  unit_price_cents  int  not null default 0,      -- copied from the product when ordered
  is_member         boolean not null default false,
  size              text not null default '' check (char_length(size) <= 20),
  quantity          smallint not null default 1 check (quantity between 1 and 20),
  name              text not null check (char_length(name) between 1 and 100),
  email             text not null check (char_length(email) between 3 and 200 and email like '%_@_%'),
  phone             text not null default '' check (char_length(phone) <= 30),
  notes             text not null default '' check (char_length(notes) <= 500),
  status            text not null default 'new' check (status in ('new', 'contacted', 'paid', 'fulfilled', 'cancelled')),
  admin_notes       text not null default '' check (char_length(admin_notes) <= 1000),
  updated_at        timestamptz not null default now()
);
create index if not exists orders_created_idx on public.orders (created_at desc);
create index if not exists orders_email_idx   on public.orders (email, created_at);

create table if not exists public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  first_name  text not null check (char_length(first_name) between 1 and 60),
  last_name   text not null default '' check (char_length(last_name) <= 60),
  email       text not null check (char_length(email) between 3 and 200 and email like '%_@_%'),
  phone       text not null default '' check (char_length(phone) <= 30),
  subject     text not null default '' check (char_length(subject) <= 150),
  message     text not null check (char_length(message) between 1 and 5000),
  is_read     boolean not null default false,
  email_sent  boolean not null default false,
  updated_at  timestamptz not null default now()
);
create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc);
create index if not exists contact_messages_email_idx   on public.contact_messages (email, created_at);

-- Fill in and lock down an order sent from the public site:
-- product name and price come from the database, never from the browser.
create or replace function public.prepare_order()
returns trigger language plpgsql security definer set search_path = public
as $$
declare p public.products;
begin
  if public.is_admin() then
    return new;              -- admins may enter orders by hand
  end if;

  select * into p from public.products where id = new.product_id;
  if not found or not p.is_visible then
    raise exception 'That item is no longer available.' using errcode = 'P0001';
  end if;
  if not p.in_stock then
    raise exception 'Sorry, % is out of stock.', p.name using errcode = 'P0001';
  end if;
  if cardinality(p.sizes) > 0 and not (new.size = any (p.sizes)) then
    raise exception 'Please choose a size.' using errcode = 'P0001';
  end if;

  -- Simple flood protection: at most 5 requests per email per 10 minutes.
  if (select count(*) from public.orders
      where email = new.email and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many requests - please try again later.' using errcode = 'P0001';
  end if;

  new.product_name     := p.name;
  new.unit_price_cents := case when new.is_member then p.member_price_cents else p.public_price_cents end;
  new.status           := 'new';
  new.admin_notes      := '';
  new.created_at       := now();
  return new;
end $$;
drop trigger if exists prepare_order on public.orders;
create trigger prepare_order before insert on public.orders
  for each row execute function public.prepare_order();

create or replace function public.prepare_contact_message()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if (select count(*) from public.contact_messages
      where email = new.email and created_at > now() - interval '10 minutes') >= 3 then
    raise exception 'Too many messages - please try again later.' using errcode = 'P0001';
  end if;
  new.is_read    := false;
  new.created_at := now();
  -- Only the email-sending Edge Function (service role) may mark a message as emailed.
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    new.email_sent := false;
  end if;
  return new;
end $$;
drop trigger if exists prepare_contact_message on public.contact_messages;
create trigger prepare_contact_message before insert on public.contact_messages
  for each row execute function public.prepare_contact_message();

-- -----------------------------------------------------------------------------
-- 8. updated_at triggers
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['settings','pages','drafts','committee_members','sponsors','products',
                           'schedule_sessions','schedule_exceptions','competitions','draw_rounds',
                           'draw_fixtures','orders','contact_messages']
  loop
    execute format('drop trigger if exists touch_updated_at on public.%I', t);
    execute format('create trigger touch_updated_at before update on public.%I
                    for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 9. Row Level Security policies
-- -----------------------------------------------------------------------------
--  Pattern for content tables:
--    "<table>: public read"  anyone (anon + signed in) can read visible rows
--    "<table>: admin all"    admins can read everything and write
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
  public_filter text;
  readable constant jsonb := jsonb_build_object(
    'settings',            'true',
    'pages',               'true',
    'committee_members',   'is_visible',
    'sponsors',            'is_visible',
    'products',            'is_visible',
    'schedule_sessions',   'is_visible',
    'schedule_exceptions', 'true',
    'competitions',        'is_active',
    'draw_rounds',         'exists (select 1 from public.competitions c where c.id = competition_id and c.is_active)',
    'draw_fixtures',       'true'
  );
begin
  for t, public_filter in select key, value #>> '{}' from jsonb_each(readable)
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: public read" on public.%I', t, t);
    execute format('drop policy if exists "%s: admin all" on public.%I', t, t);
    execute format('create policy "%s: public read" on public.%I for select to anon, authenticated using (%s)',
                   t, t, public_filter);
    execute format('create policy "%s: admin all" on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;

  -- Admin-only tables: no public access at all.
  foreach t in array array['drafts', 'publish_history']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: admin all" on public.%I', t, t);
    execute format('create policy "%s: admin all" on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;

  -- Public may INSERT (send) but never read, change or delete.
  foreach t in array array['orders', 'contact_messages']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: public send" on public.%I', t, t);
    execute format('drop policy if exists "%s: admin all" on public.%I', t, t);
    execute format('create policy "%s: public send" on public.%I for insert to anon, authenticated with check (true)', t, t);
    execute format('create policy "%s: admin all" on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;
end $$;

-- Table privileges. RLS above decides WHICH rows; these decide WHAT each role
-- may attempt at all. Granted explicitly so we don't depend on Supabase's
-- defaults, then the public (anon) role is trimmed to the bare minimum.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on
  public.settings, public.pages, public.committee_members, public.sponsors, public.products,
  public.schedule_sessions, public.schedule_exceptions, public.competitions,
  public.draw_rounds, public.draw_fixtures
  to anon;
grant insert on public.orders, public.contact_messages to anon;
grant execute on function public.is_admin(), public.sydney_today() to anon, authenticated;

revoke all on public.admins, public.drafts, public.publish_history from anon;
revoke update, delete, truncate on public.orders, public.contact_messages from anon;
revoke select on public.orders, public.contact_messages from anon;
revoke insert, update, delete, truncate on
  public.settings, public.pages, public.committee_members, public.sponsors, public.products,
  public.schedule_sessions, public.schedule_exceptions, public.competitions,
  public.draw_rounds, public.draw_fixtures
  from anon;

-- -----------------------------------------------------------------------------
-- 10. One-call page loader for the public site (and the editor preview)
-- -----------------------------------------------------------------------------
--  get_public_page('home') returns everything the page needs in ONE request:
--    { settings, page: {slug,title,blocks}, pages: [{slug,title}], data: {...} }
--  `data` only includes the lists that the page's visible sections use.
-- -----------------------------------------------------------------------------

create or replace function public._page_data(p_types text[])
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'sponsors', case when 'sponsors' = any(p_types) then (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'logo_url', logo_url, 'logo_alt', logo_alt,
               'website_url', website_url) order by sort, name), '[]'::jsonb)
      from sponsors where is_visible) end,

    'committee', case when 'committee' = any(p_types) then (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'role', role, 'phone', phone, 'email', email,
               'photo_url', photo_url, 'photo_alt', photo_alt) order by sort, name), '[]'::jsonb)
      from committee_members where is_visible) end,

    'products', case when 'merch' = any(p_types) then (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', id, 'name', name, 'category', category, 'description', description,
               'member_price_cents', member_price_cents, 'public_price_cents', public_price_cents,
               'sizes', to_jsonb(sizes), 'image_url', image_url, 'image_alt', image_alt,
               'in_stock', in_stock) order by sort, name), '[]'::jsonb)
      from products where is_visible) end,

    'schedule', case when 'schedule' = any(p_types) then jsonb_build_object(
      'today', sydney_today(),
      'sessions', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', id, 'title', title, 'division', division, 'venue', venue,
                 'description', description, 'colour', colour, 'kind', kind, 'weekday', weekday,
                 'start_date', start_date, 'end_date', end_date,
                 'start_time', to_char(start_time, 'HH24:MI'), 'end_time', to_char(end_time, 'HH24:MI'),
                 'link_url', link_url) order by start_time, title), '[]'::jsonb)
        from schedule_sessions
        where is_visible
          and coalesce(end_date, 'infinity'::date) >= sydney_today() - 7
          and (kind = 'weekly' or start_date >= sydney_today() - 7)),
      'exceptions', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'session_id', e.session_id, 'date', e.on_date, 'cancelled', e.cancelled,
                 'start_time', to_char(e.start_time, 'HH24:MI'), 'end_time', to_char(e.end_time, 'HH24:MI'),
                 'venue', e.venue, 'note', e.note)), '[]'::jsonb)
        from schedule_exceptions e
        join schedule_sessions s on s.id = e.session_id and s.is_visible
        where e.on_date >= sydney_today() - 7)
    ) end,

    'draws', case when 'draws' = any(p_types) then jsonb_build_object(
      'today', sydney_today(),
      'competitions', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', c.id, 'slug', c.slug, 'name', c.name, 'layout', c.layout, 'venue', c.venue,
                 'external_url', c.external_url, 'has_duty', c.has_duty,
                 'rounds', (
                   select coalesce(jsonb_agg(jsonb_build_object(
                            'id', r.id, 'name', r.name, 'play_date', r.play_date, 'notes', r.notes,
                            'fixtures', (
                              select coalesce(jsonb_agg(jsonb_build_object(
                                       'time', to_char(f.start_time, 'HH24:MI'), 'court', f.court,
                                       'team_a', f.team_a, 'team_b', f.team_b, 'duty', f.duty_team,
                                       'score_a', f.score_a, 'score_b', f.score_b,
                                       'result', f.result_note)
                                     order by f.start_time nulls last, f.sort, f.court), '[]'::jsonb)
                              from draw_fixtures f where f.round_id = r.id)
                          ) order by r.play_date), '[]'::jsonb)
                   from draw_rounds r where r.competition_id = c.id)
               ) order by c.sort, c.name), '[]'::jsonb)
        from competitions c where c.is_active)
    ) end
  ))
$$;
revoke execute on function public._page_data(text[]) from public, anon, authenticated;

-- Section types used by a list of blocks (hidden sections ignored).
create or replace function public._block_types(p_blocks jsonb)
returns text[] language sql immutable
as $$
  select coalesce(array_agg(distinct b ->> 'type'), '{}')
  from jsonb_array_elements(coalesce(p_blocks, '[]'::jsonb)) b
  where not coalesce((b ->> 'hidden')::boolean, false)
$$;

create or replace function public.get_public_page(p_slug text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'settings', (select data from settings where id = 1),
    'page',     (select jsonb_build_object('slug', slug, 'title', title, 'blocks', blocks)
                 from pages where slug = p_slug),
    'pages',    (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'title', title) order by sort), '[]'::jsonb)
                 from pages),
    'data',     public._page_data(public._block_types((select blocks from pages where slug = p_slug))),
    'mode',     'published'
  )
$$;
grant execute on function public.get_public_page(text) to anon, authenticated;

-- Same shape, but built from the admin's DRAFT, with every list included
-- (so a freshly added section shows real data straight away). Admins only.
create or replace function public.get_draft_page(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_page jsonb;
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  v_page := coalesce(
    (select data || jsonb_build_object('slug', p_slug) from drafts where key = 'page:' || p_slug),
    (select jsonb_build_object('slug', slug, 'title', title, 'blocks', blocks) from pages where slug = p_slug));
  return jsonb_build_object(
    'settings', coalesce((select data from drafts where key = 'settings'),
                         (select data from settings where id = 1)),
    'page',     v_page,
    'pages',    (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'title', title) order by sort), '[]'::jsonb)
                 from pages),
    'data',     public._page_data(array['sponsors','committee','merch','schedule','draws']),
    'mode',     'draft'
  );
end $$;
revoke execute on function public.get_draft_page(text) from public, anon;
grant  execute on function public.get_draft_page(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 11. Publish, version history and restore
-- -----------------------------------------------------------------------------

-- Copy every draft live, then record a snapshot. Returns the new history id.
create or replace function public.publish_site(p_note text default null)
returns bigint language plpgsql security definer set search_path = public
as $$
declare
  d record;
  v_id bigint;
  v_who text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;

  for d in select key, data from drafts loop
    if d.key = 'settings' then
      insert into settings (id, data) values (1, d.data)
      on conflict (id) do update set data = excluded.data;
    else
      update pages
         set title  = coalesce(nullif(d.data ->> 'title', ''), title),
             blocks = coalesce(d.data -> 'blocks', blocks)
       where slug = substring(d.key from 6);
    end if;
  end loop;

  insert into publish_history (snapshot, note, published_by)
  values (
    jsonb_build_object(
      'settings', (select data from settings where id = 1),
      'pages',    (select coalesce(jsonb_object_agg(slug, jsonb_build_object('title', title, 'blocks', blocks)), '{}'::jsonb)
                   from pages)),
    nullif(trim(coalesce(p_note, '')), ''),
    v_who)
  returning id into v_id;

  -- Keep the 30 most recent publishes.
  delete from publish_history
   where id not in (select id from publish_history order by id desc limit 30);

  return v_id;
end $$;

-- Put an old version back live (and into the drafts, so the editor matches).
create or replace function public.restore_version(p_history_id bigint)
returns bigint language plpgsql security definer set search_path = public
as $$
declare
  v_snap jsonb;
  v_when timestamptz;
  p record;
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  select snapshot, published_at into v_snap, v_when from publish_history where id = p_history_id;
  if v_snap is null then
    raise exception 'That version no longer exists.' using errcode = 'P0001';
  end if;

  delete from drafts;
  insert into drafts (key, data, updated_by)
  values ('settings', v_snap -> 'settings', auth.jwt() ->> 'email');
  for p in select key, value from jsonb_each(v_snap -> 'pages') loop
    if exists (select 1 from pages where slug = p.key) then
      insert into drafts (key, data, updated_by) values ('page:' || p.key, p.value, auth.jwt() ->> 'email');
    end if;
  end loop;

  return public.publish_site(
    'Restored the version from ' ||
    to_char(v_when at time zone 'Australia/Sydney', 'FMDD Mon YYYY, FMHH12:MI am'));
end $$;

-- Throw away all unpublished edits.
create or replace function public.discard_drafts()
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  delete from drafts;
end $$;

revoke execute on function public.publish_site(text), public.restore_version(bigint), public.discard_drafts()
  from public, anon;
grant execute on function public.publish_site(text), public.restore_version(bigint), public.discard_drafts()
  to authenticated;

-- -----------------------------------------------------------------------------
-- 11b. Admin helpers (used by the manager screens in /admin)
-- -----------------------------------------------------------------------------
--  These run with the caller's own rights (SECURITY INVOKER), so the normal
--  "admin all" policies still apply; the is_admin() check just gives a clear
--  message instead of a silent "0 rows changed".

-- Numbers for the admin home screen and the badges in the admin menu.
create or replace function public.admin_summary()
returns jsonb language plpgsql stable security invoker set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'new_orders',      (select count(*) from orders where status = 'new'),
    'unread_messages', (select count(*) from contact_messages where not is_read),
    'unpublished',     exists (
       select 1 from drafts d
       where (d.key = 'settings' and d.data is distinct from (select data from settings where id = 1))
          or (d.key like 'page:%' and not exists (
                select 1 from pages p
                where p.slug = substring(d.key from 6)
                  and p.blocks = coalesce(d.data -> 'blocks', p.blocks)
                  and p.title  = coalesce(nullif(d.data ->> 'title', ''), p.title)))),
    'last_published',  (select jsonb_build_object('at', published_at, 'by', published_by, 'note', note)
                        from publish_history order by id desc limit 1)
  );
end $$;

-- Save the order of a list after dragging. p_ids is the new order, top first.
create or replace function public.set_sort_order(p_table text, p_ids uuid[])
returns void language plpgsql security invoker set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  if p_table not in ('sponsors', 'committee_members', 'products', 'competitions') then
    raise exception 'That list can''t be reordered.' using errcode = 'P0001';
  end if;
  execute format(
    'update public.%I t set sort = o.n * 10
       from unnest($1) with ordinality as o(id, n)
      where t.id = o.id', p_table)
  using p_ids;
end $$;

-- Replace every game in a round in one go (the draws "spreadsheet" Save button).
-- p_fixtures: [{start_time:'17:00', court, team_a, team_b, duty_team,
--               score_a, score_b, result_note}, ...] in display order.
-- Rows with no teams at all are skipped. All-or-nothing: on any error nothing changes.
create or replace function public.save_round_fixtures(p_round_id uuid, p_fixtures jsonb)
returns int language plpgsql security invoker set search_path = public
as $$
declare v_count int;
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  if not exists (select 1 from draw_rounds where id = p_round_id) then
    raise exception 'That round no longer exists.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(p_fixtures, '[]'::jsonb)) <> 'array' then
    raise exception 'The games list is not valid.' using errcode = 'P0001';
  end if;

  delete from draw_fixtures where round_id = p_round_id;
  insert into draw_fixtures (round_id, start_time, court, team_a, team_b, duty_team,
                             score_a, score_b, result_note, sort)
  select p_round_id,
         nullif(trim(f ->> 'start_time'), '')::time,
         left(trim(coalesce(f ->> 'court', '')), 60),
         left(trim(coalesce(f ->> 'team_a', '')), 60),
         left(trim(coalesce(f ->> 'team_b', '')), 60),
         left(trim(coalesce(f ->> 'duty_team', '')), 60),
         nullif(trim(f ->> 'score_a'), '')::smallint,
         nullif(trim(f ->> 'score_b'), '')::smallint,
         left(trim(coalesce(f ->> 'result_note', '')), 80),
         n * 10
  from jsonb_array_elements(coalesce(p_fixtures, '[]'::jsonb)) with ordinality as x(f, n)
  where trim(coalesce(f ->> 'team_a', '')) <> '' or trim(coalesce(f ->> 'team_b', '')) <> '';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- "Copy last week": a new round with the same games (times, courts, teams, duty)
-- but no scores. Returns the new round's id.
create or replace function public.copy_round(p_from uuid, p_name text, p_play_date date)
returns uuid language plpgsql security invoker set search_path = public
as $$
declare v_new uuid;
begin
  if not public.is_admin() then
    raise exception 'Please sign in as an admin.' using errcode = '42501';
  end if;
  insert into draw_rounds (competition_id, name, play_date)
  select competition_id, p_name, p_play_date from draw_rounds where id = p_from
  returning id into v_new;
  if v_new is null then
    raise exception 'That round no longer exists.' using errcode = 'P0001';
  end if;
  insert into draw_fixtures (round_id, start_time, court, team_a, team_b, duty_team, sort)
  select v_new, start_time, court, team_a, team_b, duty_team, sort
  from draw_fixtures where round_id = p_from;
  return v_new;
end $$;

revoke execute on function public.admin_summary(), public.set_sort_order(text, uuid[]),
  public.save_round_fixtures(uuid, jsonb), public.copy_round(uuid, text, date) from public, anon;
grant execute on function public.admin_summary(), public.set_sort_order(text, uuid[]),
  public.save_round_fixtures(uuid, jsonb), public.copy_round(uuid, text, date) to authenticated;

-- -----------------------------------------------------------------------------
-- 12. Storage bucket for images and PDFs
-- -----------------------------------------------------------------------------
--  Public bucket: files are readable by URL, but only admins can upload,
--  replace, delete or list them. SVG is excluded because it can carry scripts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media: admin list"   on storage.objects;
drop policy if exists "media: admin upload" on storage.objects;
drop policy if exists "media: admin update" on storage.objects;
drop policy if exists "media: admin delete" on storage.objects;
create policy "media: admin list"   on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_admin());
create policy "media: admin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin());
create policy "media: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin()) with check (bucket_id = 'media' and public.is_admin());
create policy "media: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());

-- =============================================================================
-- 13. Seed data (only added to empty tables, so re-running is safe)
-- =============================================================================
--  Taken from the existing test site (lakasthellama.github.io). Replace the
--  placeholder phone numbers, social links and photos from the admin area.
--
--  >>> IMPORTANT: put YOUR email(s) in the admins insert below before running. <<<

insert into public.admins (email, name)
select 'lukascvallnorton@gmail.com', 'Club Secretary'
where not exists (select 1 from public.admins);

-- ---- Site-wide settings -----------------------------------------------------
insert into public.settings (id, data)
select 1, $json${
  "clubName": "Central Coast Volleyball Club",
  "shortName": "CCVC",
  "logo": { "url": "assets/img/ccvc-logo.png", "alt": "Central Coast Volleyball Club logo" },
  "theme": {
    "primary": "#1E4FD8",
    "dark": "#0B1A3A",
    "accent": "#F5C400",
    "background": "#FFFFFF",
    "text": "#14213D"
  },
  "ticker": {
    "enabled": true,
    "items": [
      "Season 2026 underway - Men's Div 2 playing Saturdays at Sydney Olympic Park",
      "Registration open for all sessions - join us today!",
      "Club merch orders open - hoodie + bottle available",
      "Beginners training every Thursday at Niagara Park Stadium"
    ]
  },
  "nav": [
    { "label": "Home",     "url": "index.html" },
    { "label": "Play",     "url": "play.html" },
    { "label": "Draws",    "url": "draws.html" },
    { "label": "Merch",    "url": "merch.html" },
    { "label": "Contact",  "url": "contact.html" },
    { "label": "FAQ",      "url": "faq.html" },
    { "label": "Register", "url": "register.html", "highlight": true }
  ],
  "contact": {
    "email": "secretary.ccvc@gmail.com",
    "formRecipient": "secretary.ccvc@gmail.com",
    "phone": "",
    "location": "Niagara Park Stadium, Central Coast NSW",
    "locationUrl": "https://maps.google.com/?q=Niagara+Park+Stadium"
  },
  "socials": {
    "youtube":        { "url": "", "label": "YouTube",   "blurb": "Match highlights & training" },
    "instagram":      { "url": "https://www.instagram.com/ccvc_volleyball/", "label": "Instagram", "blurb": "Daily club updates", "handle": "@ccvc_volleyball" },
    "facebookIndoor": { "url": "", "label": "Facebook",  "blurb": "Indoor volleyball community" },
    "facebookBeach":  { "url": "", "label": "Facebook",  "blurb": "Beach volleyball community" },
    "whatsapp":       { "url": "", "label": "WhatsApp",  "blurb": "Main messaging platform" }
  },
  "embed": { "enabled": false, "type": "youtube", "url": "" },
  "registerUrl": "https://registration.revolutionise.com.au/volleyballnsw/register/",
  "footer": {
    "blurb": "Central Coast Volleyball Club Inc - located between Sydney and Newcastle, NSW. Volleyball NSW affiliated & not-for-profit. More than just a club.",
    "policies": [
      { "label": "Terms & Conditions", "url": "" },
      { "label": "Youth Policy",       "url": "" },
      { "label": "Covid Policy",       "url": "" },
      { "label": "Info Pack",          "url": "" },
      { "label": "Game Rules",         "url": "" }
    ],
    "affiliation": { "label": "Volleyball NSW", "url": "https://volleyballnsw.com.au" }
  },
  "seo": {
    "description": "Central Coast Volleyball Club (CCVC) - a Volleyball NSW-affiliated, not-for-profit club for all levels, from beginners to representatives."
  }
}$json$::jsonb
where not exists (select 1 from public.settings);

-- ---- Pages (each is a list of sections) -------------------------------------
insert into public.pages (slug, title, sort, blocks)
select v.slug, v.title, v.sort, v.blocks::jsonb
from (values
('home', 'Home', 1, $json$[
  { "id": "home-hero", "type": "hero", "data": {
      "size": "large",
      "eyebrow": "Central Coast, NSW",
      "title": "Central Coast", "accent": "Volleyball", "titleEnd": "Club",
      "text": "More than just a club. From beginners to representatives - there's a place for you at CCVC.",
      "image": { "url": "assets/img/hero-spike.jpg", "alt": "A CCVC player jumping to spike the ball in an indoor stadium" },
      "buttons": [
        { "label": "Register now",  "url": "register.html", "style": "accent" },
        { "label": "View sessions", "url": "play.html",     "style": "outline" }
      ],
      "stats": [
        { "value": "15+",  "label": "Sessions / week" },
        { "value": "200+", "label": "Members" },
        { "value": "All",  "label": "Skill levels" }
      ] } },
  { "id": "home-about", "type": "text-image", "data": {
      "eyebrow": "About us",
      "title": "Who we", "accent": "are",
      "text": "Central Coast Volleyball Club Inc (CCVC) is located between Sydney and Newcastle in NSW. We are a Volleyball NSW-affiliated, not-for-profit club catering to all levels of ability.\n\nWhether you're looking to play at a competitive level or simply want a fun way to keep fit and make new friends, come see us. CCVC provides opportunities for everyone to enjoy sport, learn new skills, and compete fairly.",
      "image": { "url": "assets/img/team-photo.jpg", "alt": "CCVC members together for a team photo on court" },
      "imageSide": "right",
      "button": { "label": "Explore sessions", "url": "play.html" } } },
  { "id": "home-draw", "type": "draws", "data": {
      "eyebrow": "This week", "title": "Social comp draw",
      "competitions": ["social-comp"],
      "button": { "label": "All draws & results", "url": "draws.html" } } },
  { "id": "home-ways", "type": "cards", "data": {
      "eyebrow": "Get involved", "title": "Ways to play", "style": "dark",
      "cards": [
        { "title": "Beginners training", "text": "Never played? Our coaches teach the fundamentals in a friendly environment.", "details": ["Niagara Park Stadium", "Thursdays 5:30 pm"] },
        { "title": "ABC grade training", "text": "Thursday night social mixed training for all levels. Skills and games for everyone.", "details": ["Niagara Park Stadium", "Thursdays 7:00 pm"] },
        { "title": "Social competition", "text": "Fun, friendly volleyball without the full rep commitment.", "details": ["Terrigal Stadium", "Sundays from 5:00 pm"] },
        { "title": "Scrimmage training", "text": "High-intensity match play to sharpen your competitive edge.", "details": ["Niagara Park Stadium", "Fridays 7:00 pm"] },
        { "title": "Women's & girls reps", "text": "Representative volleyball for women and girls, competing at state level.", "details": ["Niagara Park Stadium", "Mondays"] },
        { "title": "Men's & boys reps", "text": "Representative volleyball in the Sydney Volleyball League and state competitions.", "details": ["Sydney Olympic Park", "Saturdays in season"] }
      ],
      "button": { "label": "See the full timetable", "url": "play.html" } } },
  { "id": "home-media", "type": "carousel", "data": {
      "eyebrow": "Media", "title": "Highlights & gallery",
      "items": [
        { "type": "image", "url": "assets/img/hero-spike.jpg",   "alt": "A CCVC player spiking at the net", "caption": "Match day" },
        { "type": "image", "url": "assets/img/action-court.jpg", "alt": "Players in position during a rally", "caption": "Training night" },
        { "type": "image", "url": "assets/img/action-block.jpg", "alt": "A spike going past the block", "caption": "Rep game" },
        { "type": "image", "url": "assets/img/team-photo.jpg",   "alt": "CCVC members team photo", "caption": "Club social" }
      ] } },
  { "id": "home-socials", "type": "socials", "data": { "eyebrow": "Follow us", "title": "Find us online" } },
  { "id": "home-sponsors", "type": "sponsors", "data": { "eyebrow": "Partners", "title": "Brought to you by" } },
  { "id": "home-cta", "type": "cta", "data": {
      "title": "Ready to play?",
      "text": "Join the CCVC family today. All skill levels welcome.",
      "buttons": [
        { "label": "Register now", "url": "register.html", "style": "accent" },
        { "label": "Get in touch", "url": "contact.html",  "style": "outline" }
      ] } }
]$json$),

('play', 'Play', 2, $json$[
  { "id": "play-hero", "type": "hero", "data": {
      "size": "small", "title": "Ways to", "accent": "play",
      "text": "All sessions, all levels - find your place at CCVC." } },
  { "id": "play-schedule", "type": "schedule", "data": {
      "eyebrow": "Timetable", "title": "This week at CCVC",
      "text": "You must be registered with the club before you step onto the court." } },
  { "id": "play-sessions", "type": "cards", "data": {
      "eyebrow": "Sessions", "title": "What we run", "style": "light",
      "cards": [
        { "title": "Beginners training", "text": "Never played volleyball? Come along on a Thursday evening. Our coaches will guide you through the basics in a welcoming, low-pressure environment.", "details": ["Niagara Park Stadium", "Thursdays 5:30-7:00 pm"] },
        { "title": "ABC grade training", "text": "Social mixed training for first-timers through to experienced players - skills training and games for all levels.", "details": ["Niagara Park Stadium", "Thursdays 7:00-10:00 pm"] },
        { "title": "Scrimmage training", "text": "High-intensity scrimmage sessions for players looking to sharpen their competitive skills.", "details": ["Niagara Park Stadium", "Fridays 7:00-9:00 pm"] },
        { "title": "Social competition", "text": "Fun, friendly games for all skill levels. Check the draws page for weekly match-ups.", "details": ["Terrigal Stadium", "Sundays 5:00-9:00 pm"] },
        { "title": "Women's & girls reps", "text": "Representative volleyball for women and girls competing at state level. Contact us for current season details.", "details": ["Niagara Park Stadium", "Mondays"] },
        { "title": "Men's & boys reps", "text": "Sydney Volleyball League teams, including Men's Division 2, playing Saturdays during the season.", "details": ["Sydney Olympic Park", "Saturdays in season"] }
      ] } },
  { "id": "play-cta", "type": "cta", "data": {
      "title": "Not registered yet?", "text": "Registration is done through Volleyball NSW and only takes a few minutes.",
      "buttons": [ { "label": "How to register", "url": "register.html", "style": "accent" } ] } }
]$json$),

('draws', 'Draws', 3, $json$[
  { "id": "draws-hero", "type": "hero", "data": {
      "size": "small", "title": "Draws &", "accent": "results",
      "text": "Who's playing, where and when - plus the latest scores." } },
  { "id": "draws-all", "type": "draws", "data": {
      "eyebrow": "Weekly draw", "title": "Fixtures & results", "competitions": [] } }
]$json$),

('merch', 'Merch', 4, $json$[
  { "id": "merch-hero", "type": "hero", "data": {
      "size": "small", "title": "Club", "accent": "merch",
      "text": "Rep your club. Orders are placed in bulk - send a request and we'll be in touch." } },
  { "id": "merch-grid", "type": "merch", "data": {
      "eyebrow": "Shop", "title": "Available now",
      "text": "No payment is taken online. We'll contact you to arrange payment when the bulk order is placed." } }
]$json$),

('contact', 'Contact', 5, $json$[
  { "id": "contact-hero", "type": "hero", "data": {
      "size": "small", "title": "Contact", "accent": "us",
      "text": "Any enquiries? Reach us through the form, our socials, or by email." } },
  { "id": "contact-form", "type": "contact", "data": {
      "title": "Send a message",
      "asideTitle": "Response times",
      "asideText": "We aim to respond to all messages within 2 business days. For urgent matters please reach out on Instagram or Facebook.\n\nPlease be respectful - our team are volunteers giving their time to keep the club running." } },
  { "id": "contact-committee", "type": "committee", "data": {
      "eyebrow": "Committee", "title": "Want to talk directly?",
      "text": "Please respect our team - we may not always be available to answer straight away." } }
]$json$),

('faq', 'FAQ', 6, $json$[
  { "id": "faq-hero", "type": "hero", "data": {
      "size": "small", "title": "Frequently asked", "accent": "questions",
      "text": "Answers to common questions about CCVC, our sessions, registration and more." } },
  { "id": "faq-list", "type": "faq", "data": {
      "title": "", "items": [
        { "q": "How do I register with the club?", "a": "Registration is done through Volleyball NSW's online system. Head to our Register page for a direct link and step-by-step instructions. You'll need to create a Volleyball NSW account and select CCVC as your club.\n\nOnce registered you'll receive a confirmation email. Bring it (or show it on your phone) the first time you attend a session." },
        { "q": "What does it cost to join?", "a": "Membership fees vary depending on the type of membership (social, competitive, junior and so on). Current pricing is listed on the Register page.\n\nThere may also be a small Volleyball NSW affiliation fee in addition to the club membership fee. Both are paid online when you register." },
        { "q": "I've never played volleyball - can I still join?", "a": "Absolutely! We run a dedicated Beginners Training session every Thursday evening at Niagara Park Stadium. Our coaches start from the very basics - no experience required.\n\nJust make sure you're registered before stepping on court." },
        { "q": "What sessions does CCVC run?", "a": "Monday: Women's & Girls Reps and Men's & Boys Reps (Niagara Park Stadium)\nThursday: Beginners Training (5:30 pm) and ABC Grade Training (7:00 pm)\nFriday: Scrimmage games\nSaturday: Sydney Volleyball League games at Sydney Olympic Park (in season)\nSunday: Social Competition (Terrigal Stadium)\n\nSee the Play page for the full weekly timetable." },
        { "q": "What should I bring to training?", "a": "For indoor sessions: court shoes (non-marking soles), comfortable sportswear, a water bottle, and your registration confirmation for your first session.\n\nKnee pads are recommended for defensive players but not required. Balls are provided by the club." },
        { "q": "How does the social competition work?", "a": "Our social competition runs on Sunday evenings. Teams are allocated courts and matched against other CCVC teams of a similar level. Each week's draw is published on the Draws page, including which team is on duty (setting up and packing away).\n\nSocial comp is open to all registered members. If you don't have a team, let us know and we'll try to place you with one." },
        { "q": "How do I get into the representative program?", "a": "Our rep program (women's, men's, girls and boys) competes in state-level competitions through Volleyball NSW and the Sydney Volleyball League. Selection is managed by our coaches and usually takes place at the start of each season.\n\nCome to regular training and let a coach or the committee know you're interested." },
        { "q": "How does club merch ordering work?", "a": "Club merch (hoodies, water bottles, jerseys and so on) is ordered in bulk once enough members have sent requests. Head to the Merch page, choose your item and size, and send a request.\n\nWe'll contact you when an order is ready to go out and sort out payment then, so there can sometimes be a wait before items arrive." },
        { "q": "Is the club suitable for juniors?", "a": "Yes! We welcome junior players and have a Youth Policy to ensure a safe and positive environment. All our coaches hold a valid Working With Children Check.\n\nJunior members must be registered through Volleyball NSW, and parent/guardian consent is required." },
        { "q": "How do I contact the club?", "a": "Use the form on our Contact page, email secretary.ccvc@gmail.com, or message us on Instagram or Facebook. We aim to reply within 2 business days." }
      ] } },
  { "id": "faq-cta", "type": "cta", "data": {
      "title": "Still have questions?", "text": "Our committee is happy to help with anything not covered above.",
      "buttons": [ { "label": "Contact us", "url": "contact.html", "style": "accent" } ] } }
]$json$),

('register', 'Register', 7, $json$[
  { "id": "register-hero", "type": "hero", "data": {
      "size": "small", "title": "Register with", "accent": "CCVC",
      "text": "Join the club today. All skill levels welcome - from first-timers to experienced competitors." } },
  { "id": "register-types", "type": "cards", "data": {
      "eyebrow": "Memberships", "title": "Choose your membership", "style": "light",
      "cards": [
        { "title": "Social", "price": "$TBA per season", "text": "Social competition games and Thursday night training. Regular volleyball without the competitive pressure." },
        { "title": "Competitive", "price": "$TBA per season", "text": "All training sessions including ABC Grade, Scrimmage and representative program trials." },
        { "title": "Junior", "price": "$TBA per season", "text": "For players under 18. Junior sessions and beginner training. Parent/guardian consent required." },
        { "title": "Family", "price": "$TBA per season", "text": "Register two or more family members at a discounted combined rate. Contact us for exact pricing." }
      ] } },
  { "id": "register-steps", "type": "cards", "data": {
      "eyebrow": "How it works", "title": "Registering in four steps", "style": "numbered",
      "cards": [
        { "title": "Choose a membership", "text": "Pick the membership type that suits you from the list above." },
        { "title": "Register with Volleyball NSW", "text": "Complete the official registration on the Volleyball NSW portal and select CCVC as your club." },
        { "title": "Check your email", "text": "You'll get a confirmation email once your registration is processed." },
        { "title": "Come and play", "text": "Show your confirmation at your first session and get playing!" }
      ] } },
  { "id": "register-cta", "type": "cta", "data": {
      "title": "Register via Volleyball NSW", "text": "The official registration portal - required for all members.",
      "buttons": [
        { "label": "Go to the registration portal", "url": "https://registration.revolutionise.com.au/volleyballnsw/register/", "style": "accent" },
        { "label": "Ask us a question", "url": "contact.html", "style": "outline" }
      ] } }
]$json$)
) as v(slug, title, sort, blocks)
where not exists (select 1 from public.pages);

-- ---- Committee ----------------------------------------------------------------
insert into public.committee_members (name, role, phone, email, photo_url, photo_alt, sort)
select * from (values
  ('Elizabeth Meyer',        'President',      '0400 000 000', '', '', '', 1),
  ('Lukas Cedervall Norton', 'Vice-President', '0400 000 000', '', '', '', 2),
  ('Steven Hunter',          'Treasurer',      '0400 000 000', '', '', '', 3)
) v
where not exists (select 1 from public.committee_members);

-- ---- Sponsors -----------------------------------------------------------------
insert into public.sponsors (name, logo_url, logo_alt, website_url, sort)
select * from (values
  ('Volleyball NSW',            'assets/img/sponsors/volleyball-nsw.png', 'Volleyball NSW logo',            'https://volleyballnsw.com.au', 1),
  ('Sportecessary Clothing Inc', 'assets/img/sponsors/sportecessary.png', 'Sportecessary Clothing Inc logo', '',                             2)
) v
where not exists (select 1 from public.sponsors);

-- ---- Merch --------------------------------------------------------------------
insert into public.products (name, category, description, member_price_cents, public_price_cents, sizes, image_url, image_alt, sort)
select * from (values
  ('CCVC Hoodie',  'Rep Gear', 'Warm, comfortable CCVC-branded hoodie.', 7000, 8000,
     array['XXS','XS','S','M','L','XL','XXL'], '', '', 1),
  ('Bottle - Blue', 'Rep Gear', 'CCVC-branded insulated water bottle - keeps drinks cold for 24 hours.', 4000, 5000,
     array[]::text[], '', '', 2)
) v
where not exists (select 1 from public.products);

-- ---- Weekly schedule ----------------------------------------------------------
insert into public.schedule_sessions (title, division, venue, description, colour, kind, weekday, start_date, start_time, end_time, link_url)
select * from (values
  ('Women''s & Girls Reps', 'Representative', 'Niagara Park Stadium', 'Representative training for women and girls.', '#C2185B', 'weekly', 1, date '2026-01-05', time '17:30', time '20:00', ''),
  ('Men''s & Boys Reps',    'Representative', 'Niagara Park Stadium', 'Representative training for men and boys.',   '#1E4FD8', 'weekly', 1, date '2026-01-05', time '19:30', time '22:00', ''),
  ('Beginners Training',    'Training',       'Niagara Park Stadium', 'Never played? Start here.',                     '#2E7D32', 'weekly', 4, date '2026-01-08', time '17:30', time '19:00', ''),
  ('ABC Grade Training',    'Training',       'Niagara Park Stadium', 'Social mixed training for all levels.',         '#00838F', 'weekly', 4, date '2026-01-08', time '19:00', time '22:00', ''),
  ('Scrimmage Games',       'Training',       'Niagara Park Stadium', 'High-intensity match play.',                    '#6A1B9A', 'weekly', 5, date '2026-01-09', time '19:00', time '21:00', ''),
  ('Men''s Div 2',          'SVL',            'Sydney Olympic Park',  'Sydney Volleyball League - Men''s Division 2.', '#0B1A3A', 'weekly', 6, date '2026-05-02', time '14:00', time '16:00', 'https://www.volleyballnsw.com.au/games/team/26016/411673'),
  ('Social Competition',    'Social',         'Terrigal Stadium',     'Sunday social comp - see the draw.',            '#E65100', 'weekly', 7, date '2026-01-11', time '17:00', time '21:00', 'draws.html')
) v
where not exists (select 1 from public.schedule_sessions);

-- A one-off event, and two public holidays cancelled for one week only.
do $$
declare v_scrim uuid;
begin
  if not exists (select 1 from public.schedule_exceptions) then
    select id into v_scrim from public.schedule_sessions where title = 'Scrimmage Games' limit 1;
    if v_scrim is not null then
      insert into public.schedule_exceptions (session_id, on_date, cancelled, note) values
        (v_scrim, date '2026-12-25', true, 'Christmas Day - no session'),
        (v_scrim, date '2027-01-01', true, 'New Year''s Day - no session');
    end if;
  end if;
  if not exists (select 1 from public.schedule_sessions where kind = 'once') then
    insert into public.schedule_sessions (title, division, venue, description, colour, kind, weekday, start_date, start_time, end_time)
    values ('Club BBQ & Social Night', 'Social', 'Niagara Park Stadium', 'End-of-year get-together. All members and families welcome.',
            '#F5C400', 'once', null, public.sydney_today() + 12, time '18:00', time '21:00');
  end if;
end $$;

-- ---- Draws --------------------------------------------------------------------
insert into public.competitions (slug, name, layout, venue, external_url, has_duty, sort)
select * from (values
  ('social-comp',   'Social Comp',                'courts', 'Terrigal Stadium',    '',                                                         true,  1),
  ('svl-mens-div2', 'SVL Men''s Division 2',      'list',   'Sydney Olympic Park', 'https://www.volleyballnsw.com.au/games/team/26016/411673', false, 2)
) v
where not exists (select 1 from public.competitions);

do $$
declare
  v_social uuid;
  v_svl    uuid;
  v_round  uuid;
  -- The 9 social comp teams from the April draw.
  teams text[] := array['Hugo''s','Pookies','Red Devils','Braussies','Spike it','Change ups',
                        'Zingerbox','Island Kids','Hit That'];
  t text[];
  n int;
  wk int;
  v_date date;
  next_sunday date := public.sydney_today() + ((7 - extract(isodow from public.sydney_today())::int) % 7);
begin
  if exists (select 1 from public.draw_rounds) then return; end if;
  select id into v_social from public.competitions where slug = 'social-comp';
  select id into v_svl    from public.competitions where slug = 'svl-mens-div2';

  -- Exactly as published on Sunday 12 April 2026.
  insert into public.draw_rounds (competition_id, name, play_date)
  values (v_social, 'Week 1', date '2026-04-12') returning id into v_round;
  insert into public.draw_fixtures (round_id, start_time, court, team_a, team_b, duty_team, sort) values
    (v_round, '17:00', 'Court 1', 'Hugo''s',    'Pookies',     'Red Devils', 1),
    (v_round, '17:00', 'Court 2', 'Braussies',  'Spike it',    'Change ups', 2),
    (v_round, '17:00', 'Court 3', 'Zingerbox',  'Island Kids', 'Hit That',   3),
    (v_round, '18:55', 'Court 1', 'Pookies',    'Red Devils',  'Hugo''s',    4),
    (v_round, '18:55', 'Court 2', 'Change ups', 'Island Kids', 'Braussies',  5),
    (v_round, '18:55', 'Court 3', 'Hit That',   'Spike it',    'Zingerbox',  6);

  -- Sample rounds around today (two played with scores, four upcoming),
  -- so the "this week" view has something to show straight away.
  for wk in -2..3 loop
    v_date := next_sunday + wk * 7;
    n := (wk + 2) * 2;                       -- rotate teams each week
    t := teams[(n % 9) + 1 : 9] || teams[1 : (n % 9)];
    insert into public.draw_rounds (competition_id, name, play_date)
    values (v_social, 'Week ' || (wk + 4), v_date) returning id into v_round;
    insert into public.draw_fixtures (round_id, start_time, court, team_a, team_b, duty_team, score_a, score_b, sort) values
      (v_round, '17:00', 'Court 1', t[1], t[2], t[3], case when wk < 0 then 2 end, case when wk < 0 then 1 end, 1),
      (v_round, '17:00', 'Court 2', t[4], t[5], t[6], case when wk < 0 then 0 end, case when wk < 0 then 2 end, 2),
      (v_round, '17:00', 'Court 3', t[7], t[8], t[9], case when wk < 0 then 2 end, case when wk < 0 then 0 end, 3),
      (v_round, '18:55', 'Court 1', t[2], t[3], t[1], case when wk < 0 then 1 end, case when wk < 0 then 2 end, 4),
      (v_round, '18:55', 'Court 2', t[6], t[8], t[4], case when wk < 0 then 2 end, case when wk < 0 then 1 end, 5),
      (v_round, '18:55', 'Court 3', t[9], t[5], t[7], case when wk < 0 then 1 end, case when wk < 0 then 2 end, 6);
  end loop;

  -- SVL: our Men's Div 2 team (from the old site's notice).
  insert into public.draw_rounds (competition_id, name, play_date)
  values (v_svl, 'Round 3', date '2026-05-30') returning id into v_round;
  insert into public.draw_fixtures (round_id, start_time, court, team_a, team_b, sort)
  values (v_round, '14:00', 'Sydney Olympic Park', 'CCVC Men''s Div 2', 'Sydney South West VC', 1);
end $$;

-- Record the starting point as the first published version.
insert into public.publish_history (snapshot, note, published_by)
select jsonb_build_object(
         'settings', (select data from public.settings where id = 1),
         'pages', (select jsonb_object_agg(slug, jsonb_build_object('title', title, 'blocks', blocks)) from public.pages)),
       'Original site content', 'setup'
where not exists (select 1 from public.publish_history);
