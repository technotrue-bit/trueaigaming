-- Checks for supabase/migrations/0003_rate_limits.sql. Run as a superuser after the shim and every migration.
-- Every failed assertion raises an exception. The last statement prints "rate limits ok".
\set ON_ERROR_STOP on
set client_min_messages = warning;

create schema r;

-- take_rate_limit as the service role, the only role the API uses for it.
create function r.take(uid uuid, act text, mx integer, win integer) returns integer
language plpgsql as $$
declare
  v integer;
begin
  set local role service_role;
  v := take_rate_limit(uid, act, mx, win);
  reset role;
  return v;
exception when others then
  reset role;
  raise;
end;
$$;

-- Runs sql as a role and fails unless it raises SQLSTATE state.
create function r.expect(label text, who text, sql text, state text) returns void
language plpgsql as $$
declare
  got_state text;
  got_msg text;
begin
  begin
    if who <> 'postgres' then execute format('set local role %I', who); end if;
    execute sql;
  exception when others then
    get stacked diagnostics got_state = returned_sqlstate, got_msg = message_text;
    reset role;
    if got_state <> state then
      raise exception 'FAIL %: expected SQLSTATE % but got % (%)', label, state, got_state, got_msg;
    end if;
    return;
  end;
  reset role;
  raise exception 'FAIL %: expected SQLSTATE % but the statement succeeded', label, state;
end;
$$;

create function r.eq(label text, got bigint, want bigint) returns void
language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: expected % but got %', label, want, got; end if;
end;
$$;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-0000000000c1', 'rate-a@example.com'),
  ('bbbbbbbb-0000-0000-0000-0000000000c2', 'rate-b@example.com'),
  ('cccccccc-0000-0000-0000-0000000000c3', 'rate-c@example.com');

do $$
declare
  a constant uuid := 'aaaaaaaa-0000-0000-0000-0000000000c1';
  b constant uuid := 'bbbbbbbb-0000-0000-0000-0000000000c2';
  c constant uuid := 'cccccccc-0000-0000-0000-0000000000c3';
  wait integer;
begin
  perform r.eq('rls enabled', (select count(*) from pg_class where oid = 'rate_limit_hits'::regclass and relrowsecurity), 1);

  -- Browser roles can neither call the function nor touch the table.
  perform r.expect('anon cannot call', 'anon', format($q$select take_rate_limit(%L, 'handle', 5, 60)$q$, a), '42501');
  perform r.expect('authenticated cannot call', 'authenticated', format($q$select take_rate_limit(%L, 'handle', 5, 60)$q$, a), '42501');
  perform r.expect('anon cannot read', 'anon', 'select * from rate_limit_hits', '42501');
  perform r.expect('authenticated cannot read', 'authenticated', 'select * from rate_limit_hits', '42501');
  perform r.expect('authenticated cannot insert', 'authenticated', format($q$insert into rate_limit_hits (user_id, action) values (%L, 'handle')$q$, a), '42501');
  perform r.expect('authenticated cannot delete', 'authenticated', 'delete from rate_limit_hits', '42501');

  -- Up to max uses pass and are recorded; the next is refused with the seconds to wait, and is not recorded.
  perform r.eq('use 1', r.take(a, 'handle', 3, 3600), 0);
  perform r.eq('use 2', r.take(a, 'handle', 3, 3600), 0);
  perform r.eq('use 3', r.take(a, 'handle', 3, 3600), 0);
  wait := r.take(a, 'handle', 3, 3600);
  if wait < 3590 or wait > 3600 then raise exception 'FAIL refused use waits about an hour: got %', wait; end if;
  perform r.eq('refused use not recorded', (select count(*) from rate_limit_hits where user_id = a and action = 'handle'), 3);

  -- Other actions and other accounts have their own counts.
  perform r.eq('another action passes', r.take(a, 'thumbnail', 3, 3600), 0);
  perform r.eq('another account passes', r.take(b, 'handle', 3, 3600), 0);

  -- Uses older than the window stop counting and are deleted.
  update rate_limit_hits set created_at = now() - interval '2 hours' where user_id = a and action = 'handle';
  perform r.eq('passes once the window has moved on', r.take(a, 'handle', 3, 3600), 0);
  perform r.eq('old uses deleted', (select count(*) from rate_limit_hits where user_id = a and action = 'handle'), 1);

  -- The wait counts from the oldest use still in the window.
  insert into rate_limit_hits (user_id, action, created_at) values (c, 'match_ticket', now() - interval '3590 seconds');
  wait := r.take(c, 'match_ticket', 1, 3600);
  if wait < 1 or wait > 10 then raise exception 'FAIL wait counts from the oldest use: got %', wait; end if;

  -- Bad arguments are refused.
  perform r.expect('unknown action', 'postgres', format($q$select r.take(%L, 'other', 3, 60)$q$, a), '23514');
  perform r.expect('max below 1', 'postgres', format($q$select r.take(%L, 'handle', 0, 60)$q$, a), 'P0001');
  perform r.expect('window below 1', 'postgres', format($q$select r.take(%L, 'handle', 3, 0)$q$, a), 'P0001');
  perform r.expect('no user', 'postgres', $q$select r.take(null, 'handle', 3, 60)$q$, 'P0001');

  -- Deleting the account deletes its uses.
  delete from auth.users where id = a;
  perform r.eq('uses gone with the account', (select count(*) from rate_limit_hits where user_id = a), 0);
end;
$$;

drop schema r cascade;
delete from rate_limit_hits;
delete from auth.users where email like 'rate-%@example.com';

select 'rate limits ok';
