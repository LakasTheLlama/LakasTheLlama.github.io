-- Security and behaviour tests for schema.sql. Run with supabase/tests/run.sh.
-- Each check either passes silently (assert) or stops the run with FAIL.
\set ON_ERROR_STOP on
\set QUIET on

-- Helper: run a statement that MUST be refused.
create or replace function public.t_expect_fail(p_sql text, p_label text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'ok   blocked: % (%)', p_label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: "%" was allowed', p_label;
end $$;
grant execute on function public.t_expect_fail(text, text) to anon, authenticated;

-- Helper: act as a visitor / signed-in user.
create or replace function public.t_claims(p_email text)
returns void language sql as $$
  select set_config('request.jwt.claims',
    case when p_email is null then '{"role":"anon"}'
         else json_build_object('role', 'authenticated', 'email', p_email)::text end, false);
$$;

\echo '--- Visitor (anon) ---'
select public.t_claims(null);
set role anon;

do $$ begin
  assert (select count(*) from public.pages) = 7,             'visitor can read all 7 pages';
  assert (select count(*) from public.settings) = 1,          'visitor can read settings';
  assert (select count(*) from public.sponsors) = 2,          'visitor can read sponsors';
  assert (select count(*) from public.products) = 2,          'visitor can read products';
  assert (select count(*) from public.schedule_sessions) = 8, 'visitor can read sessions';
  assert (select count(*) from public.draw_fixtures) > 6,     'visitor can read fixtures';
  raise notice 'ok   visitor reads published content';
end $$;

do $$
declare j jsonb := public.get_public_page('home');
begin
  assert jsonb_array_length(j #> '{page,blocks}') = 8,      'home has 8 sections';
  assert j #> '{data,sponsors}' is not null,               'home bundle includes sponsors';
  assert j #> '{data,draws,competitions}' is not null,     'home bundle includes draws';
  assert j #> '{data,products}' is null,                   'home bundle skips products (no merch section)';
  assert j #>> '{settings,theme,accent}' = '#F5C400',      'settings come through';
  assert jsonb_array_length(j -> 'pages') = 7,              'page list for the nav';
  j := public.get_public_page('play');
  assert jsonb_array_length(j #> '{data,schedule,sessions}') = 8, 'play bundle includes sessions';
  assert jsonb_array_length(j #> '{data,schedule,exceptions}') >= 0, 'play bundle includes exceptions';
  raise notice 'ok   get_public_page returns one bundle per page';
end $$;

select public.t_expect_fail('select * from public.orders',            'visitor reads orders');
select public.t_expect_fail('select * from public.contact_messages',  'visitor reads messages');
select public.t_expect_fail('select * from public.drafts',            'visitor reads drafts');
select public.t_expect_fail('select * from public.admins',            'visitor reads admin list');
select public.t_expect_fail('select * from public.publish_history',   'visitor reads history');
select public.t_expect_fail($q$update public.pages set title = 'Hacked'$q$, 'visitor edits a page');
select public.t_expect_fail($q$insert into public.sponsors (name) values ('Spam')$q$, 'visitor adds a sponsor');
select public.t_expect_fail($q$delete from public.products$q$,         'visitor deletes products');
select public.t_expect_fail('select public.publish_site()',            'visitor publishes');
select public.t_expect_fail($q$select public.get_draft_page('home')$q$, 'visitor reads drafts via RPC');
select public.t_expect_fail($q$select public._page_data(array['merch'])$q$, 'visitor calls internal function');
select public.t_expect_fail($q$insert into storage.objects (bucket_id, name) values ('media', 'x.jpg')$q$, 'visitor uploads a file');
select public.t_expect_fail('select public.admin_summary()',           'visitor reads admin summary');
select public.t_expect_fail($q$select public.set_sort_order('sponsors', array[]::uuid[])$q$, 'visitor reorders sponsors');
select public.t_expect_fail($q$select public.save_round_fixtures((select id from public.draw_rounds limit 1), '[]')$q$, 'visitor wipes a round');
select public.t_expect_fail($q$select public.copy_round((select id from public.draw_rounds limit 1), 'X', '2030-01-01')$q$, 'visitor copies a round');

-- Orders: the browser can't set the price or status.
insert into public.orders (product_id, is_member, size, quantity, name, email, phone, unit_price_cents, status)
select id, true, 'M', 2, 'Jane Smith', 'jane@example.com', '0400 111 222', 1, 'paid'
from public.products where name = 'CCVC Hoodie';
select public.t_expect_fail(
  $q$insert into public.orders (product_id, name, email) select id, 'No Size', 'n@example.com' from public.products where name = 'CCVC Hoodie'$q$,
  'order without a size');
insert into public.orders (product_id, is_member, name, email)
select id, false, 'Sam Lee', 'sam@example.com' from public.products where name = 'Bottle - Blue';

-- Contact messages: can't pretend the email was sent.
insert into public.contact_messages (first_name, last_name, email, subject, message, email_sent, is_read)
values ('Jane', 'Smith', 'jane@example.com', 'Registration', 'How do I join?', true, true);

reset role;

do $$
declare o record;
begin
  select * into o from public.orders where email = 'jane@example.com';
  assert o.unit_price_cents = 7000, 'member price copied from product, not the browser';
  assert o.status = 'new',          'status forced to new';
  assert o.product_name = 'CCVC Hoodie', 'product name copied';
  select * into o from public.orders where email = 'sam@example.com';
  assert o.unit_price_cents = 5000, 'public price for non-member';
  assert (select not email_sent and not is_read from public.contact_messages where email = 'jane@example.com'),
         'message flags forced to unsent/unread';
  raise notice 'ok   orders and messages are sanitised on insert';
end $$;

\echo '--- Signed in, but NOT an admin ---'
select public.t_claims('stranger@example.com');
set role authenticated;
do $$ begin
  assert (select count(*) from public.orders) = 0,           'non-admin sees no orders';
  assert (select count(*) from public.contact_messages) = 0, 'non-admin sees no messages';
  assert not public.is_admin(),                               'non-admin is not admin';
  raise notice 'ok   non-admin sees nothing private';
end $$;
select public.t_expect_fail($q$insert into public.sponsors (name) values ('Spam')$q$, 'non-admin adds a sponsor');
select public.t_expect_fail($q$insert into public.drafts (key, data) values ('settings', '{}')$q$, 'non-admin writes a draft');
select public.t_expect_fail('select public.publish_site()', 'non-admin publishes');
select public.t_expect_fail($q$insert into public.admins (email) values ('stranger@example.com')$q$, 'non-admin makes themself admin');
select public.t_expect_fail($q$insert into storage.objects (bucket_id, name) values ('media', 'x.jpg')$q$, 'non-admin uploads');
select public.t_expect_fail('select public.admin_summary()', 'non-admin reads admin summary');
select public.t_expect_fail($q$select public.save_round_fixtures((select id from public.draw_rounds limit 1), '[]')$q$, 'non-admin wipes a round');
select public.t_expect_fail($q$select public.copy_round((select id from public.draw_rounds limit 1), 'X', '2030-01-01')$q$, 'non-admin copies a round');
reset role;

\echo '--- Admin ---'
select public.t_claims('secretary.ccvc@gmail.com');
set role authenticated;
do $$
declare v_hist bigint; v_first bigint;
begin
  assert public.is_admin(), 'secretary is admin';
  assert (select count(*) from public.orders) = 2,           'admin sees orders';
  assert (select count(*) from public.contact_messages) = 1, 'admin sees messages';
  update public.orders set status = 'contacted' where email = 'jane@example.com';
  update public.contact_messages set is_read = true;
  insert into public.sponsors (name, website_url) values ('Test Sponsor', 'https://example.com');
  update public.products set in_stock = false where name = 'Bottle - Blue';
  insert into storage.objects (bucket_id, name) values ('media', 'logo.jpg');

  -- Draft -> publish -> restore
  select min(id) into v_first from public.publish_history;
  insert into public.drafts (key, data)
  select 'page:home', jsonb_build_object('title', 'Home', 'blocks',
         jsonb_set(blocks, '{0,data,title}', '"Draft Title"')) from public.pages where slug = 'home';
  assert (select blocks #>> '{0,data,title}' from public.pages where slug = 'home') = 'Central Coast',
         'draft is not live before publishing';
  assert (public.get_draft_page('home') #>> '{page,blocks,0,data,title}') = 'Draft Title', 'editor sees the draft';
  v_hist := public.publish_site('Changed hero title');
  assert (select blocks #>> '{0,data,title}' from public.pages where slug = 'home') = 'Draft Title',
         'publish makes it live';
  assert (select count(*) from public.publish_history) = 2, 'publish recorded in history';
  perform public.restore_version(v_first);
  assert (select blocks #>> '{0,data,title}' from public.pages where slug = 'home') = 'Central Coast',
         'restore puts the old version back';
  assert (select count(*) from public.publish_history) = 3, 'restore is itself recorded';
  raise notice 'ok   admin manages data; draft/publish/restore work';
end $$;
select public.t_expect_fail($q$delete from public.admins where email = 'secretary.ccvc@gmail.com'$q$, 'removing the last admin');

\echo '--- Admin helpers ---'
do $$
declare
  j jsonb; v_round uuid; v_new uuid; v_ids uuid[]; v_n int;
begin
  j := public.admin_summary();
  assert (j ->> 'new_orders')::int = 1,      'summary counts new orders (one was marked contacted)';
  assert (j ->> 'unread_messages')::int = 0, 'summary counts unread messages (all marked read above)';
  assert not (j ->> 'unpublished')::boolean, 'nothing unpublished straight after a restore';
  insert into public.drafts (key, data) select 'settings', data || '{"clubName":"Changed"}' from public.settings
  on conflict (key) do update set data = excluded.data;
  assert (public.admin_summary() ->> 'unpublished')::boolean, 'a changed settings draft counts as unpublished';
  perform public.publish_site('settings');
  assert not (public.admin_summary() ->> 'unpublished')::boolean, 'publishing clears it';

  -- Drag to reorder
  select array_agg(id order by name desc) into v_ids from public.sponsors;
  perform public.set_sort_order('sponsors', v_ids);
  assert (select id from public.sponsors order by sort limit 1) = v_ids[1], 'sponsors reordered';
  begin
    perform public.set_sort_order('orders', array[]::uuid[]);
    raise exception 'FAIL: reordering orders was allowed';
  exception when sqlstate 'P0001' then null;
  end;

  -- Save a round's games in one go, then copy it
  select r.id into v_round from public.draw_rounds r
  join public.competitions c on c.id = r.competition_id where c.slug = 'social-comp' order by r.play_date limit 1;
  v_n := public.save_round_fixtures(v_round, '[
    {"start_time":"17:00","court":"Court 1","team_a":"Aces","team_b":"Blockers","duty_team":"Diggers","score_a":"2","score_b":"1"},
    {"start_time":"","court":"Court 2","team_a":"Setters","team_b":"Spikers","score_a":"","score_b":null},
    {"team_a":"  ","team_b":""}]');
  assert v_n = 2, 'blank rows skipped';
  assert (select count(*) from public.draw_fixtures where round_id = v_round) = 2, 'round replaced';
  assert (select score_a from public.draw_fixtures where round_id = v_round and team_a = 'Aces') = 2, 'scores saved';
  assert (select start_time is null and score_a is null from public.draw_fixtures where team_a = 'Setters'), 'blanks become empty';
  begin
    perform public.save_round_fixtures(v_round, '[{"team_a":"X","team_b":"Y","score_a":"-1"}]');
    raise exception 'FAIL: negative score was allowed';
  exception when check_violation then null;
  end;
  assert (select count(*) from public.draw_fixtures where round_id = v_round) = 2, 'failed save changes nothing';

  v_new := public.copy_round(v_round, 'Next week', '2031-01-05');
  assert (select count(*) from public.draw_fixtures where round_id = v_new) = 2, 'copy has the same games';
  assert (select count(*) from public.draw_fixtures where round_id = v_new and score_a is not null) = 0, 'copy has no scores';
  raise notice 'ok   admin helpers: summary, reorder, save round, copy round';
end $$;
reset role;

\echo '--- Visitor again: out of stock, flood protection ---'
select public.t_claims(null);
set role anon;
select public.t_expect_fail(
  $q$insert into public.orders (product_id, name, email) select id, 'Late', 'late@example.com' from public.products where name = 'Bottle - Blue'$q$,
  'ordering an out-of-stock item');
do $$ begin
  for i in 1..3 loop
    insert into public.contact_messages (first_name, email, message) values ('Spam', 'spam@example.com', 'hi');
  end loop;
end $$;
select public.t_expect_fail(
  $q$insert into public.contact_messages (first_name, email, message) values ('Spam', 'spam@example.com', 'hi')$q$,
  '4th message in 10 minutes');
reset role;

\echo '--- Auth hook ---'
do $$ begin
  assert public.hook_before_user_created('{"user":{"email":"Secretary.CCVC@gmail.com"}}') = '{}'::jsonb, 'admin may sign up';
  assert public.hook_before_user_created('{"user":{"email":"stranger@example.com"}}') ? 'error',      'stranger refused';
  raise notice 'ok   sign-up hook only lets admins in';
end $$;

\echo 'ALL TESTS PASSED'
