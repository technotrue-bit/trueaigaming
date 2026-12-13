-- Checks for supabase/migrations/0006_player_stats.sql. Run as a superuser after the shim and every migration.
-- Every failed assertion raises an exception. The last statement prints "player stats ok".
\set ON_ERROR_STOP on
set client_min_messages = warning;

create schema g;

create function g.exec(who text, uid uuid, sql text) returns bigint
language plpgsql as $$
declare
  n bigint;
begin
  perform set_config('request.jwt.claims', case when uid is null then '' else json_build_object('sub', uid)::text end, true);
  if who <> 'postgres' then execute format('set local role %I', who); end if;
  execute sql;
  get diagnostics n = row_count;
  reset role;
  return n;
exception when others then
  reset role;
  raise;
end;
$$;

create function g.expect(label text, who text, uid uuid, sql text, state text) returns void
language plpgsql as $$
declare
  got_state text;
  got_msg text;
begin
  begin
    perform g.exec(who, uid, sql);
  exception when others then
    get stacked diagnostics got_state = returned_sqlstate, got_msg = message_text;
    reset role;
    if got_state <> state then
      raise exception 'FAIL %: expected SQLSTATE % but got % (%)', label, state, got_state, got_msg;
    end if;
    return;
  end;
  raise exception 'FAIL %: expected SQLSTATE % but the statement succeeded', label, state;
end;
$$;

create function g.eq(label text, got bigint, want bigint) returns void
language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: expected % but got %', label, want, got; end if;
end;
$$;

insert into auth.users (id, email) values
  ('cccccccc-0000-0000-0000-0000000000c3', 'time-a@example.com'),
  ('dddddddd-0000-0000-0000-0000000000d4', 'time-b@example.com');
insert into profiles (id, handle) values
  ('cccccccc-0000-0000-0000-0000000000c3', 'time-a'),
  ('dddddddd-0000-0000-0000-0000000000d4', 'time-b');

do $$
declare
  a constant uuid := 'cccccccc-0000-0000-0000-0000000000c3';
  b constant uuid := 'dddddddd-0000-0000-0000-0000000000d4';
begin
  perform g.eq('rls enabled', (select count(*) from pg_class where oid = 'play_time'::regclass and relrowsecurity), 1);

  -- The first call opens the row with what it says, capped at two minutes.
  perform g.exec('authenticated', a, $q$select add_play_time('flag-catch', 60)$q$);
  perform g.eq('first call adds its seconds', (select seconds from play_time where user_id = a and game_id = 'flag-catch'), 60);
  perform g.exec('authenticated', b, $q$select add_play_time('flag-catch', 100000)$q$);
  perform g.eq('first call is capped', (select seconds from play_time where user_id = b), 120);

  -- Later calls add no more than has passed since the row last changed (no time passes inside this transaction).
  perform g.exec('authenticated', a, $q$select add_play_time('flag-catch', 60)$q$);
  perform g.eq('no time passed, nothing added', (select seconds from play_time where user_id = a and game_id = 'flag-catch'), 60);
  update play_time set updated_at = now() - interval '90 seconds' where user_id = a;
  perform g.exec('authenticated', a, $q$select add_play_time('flag-catch', 60)$q$);
  perform g.eq('a minute after 90 s', (select seconds from play_time where user_id = a and game_id = 'flag-catch'), 120);
  update play_time set updated_at = now() - interval '40 seconds' where user_id = a;
  perform g.exec('authenticated', a, $q$select add_play_time('flag-catch', 60)$q$);
  perform g.eq('capped by the 40 s that passed', (select seconds from play_time where user_id = a and game_id = 'flag-catch'), 160);
  update play_time set updated_at = now() - interval '1 hour' where user_id = a;
  perform g.exec('authenticated', a, $q$select add_play_time('flag-catch', 3600)$q$);
  perform g.eq('capped at two minutes a call', (select seconds from play_time where user_id = a and game_id = 'flag-catch'), 280);

  -- Bad calls.
  perform g.expect('signed out', 'authenticated', null, $q$select add_play_time('flag-catch', 60)$q$, '42501');
  perform g.expect('anon cannot call', 'anon', null, $q$select add_play_time('flag-catch', 60)$q$, '42501');
  perform g.expect('zero seconds', 'authenticated', a, $q$select add_play_time('flag-catch', 0)$q$, '22023');
  perform g.expect('negative seconds', 'authenticated', a, $q$select add_play_time('flag-catch', -50)$q$, '22023');
  perform g.expect('kids game is never listed', 'authenticated', a, $q$select add_play_time('squishy-closet', 60)$q$, '23514');
  perform g.expect('unknown game', 'authenticated', a, $q$select add_play_time('nope', 60)$q$, '23514');

  -- Reads: own rows only, never user_id, and no direct writes.
  perform g.eq('a reads own row', g.exec('authenticated', a, 'select game_id, seconds from play_time'), 1);
  perform g.eq('b reads only own row', g.exec('authenticated', b, $q$select seconds from play_time where game_id = 'flag-catch'$q$), 1);
  perform g.expect('user_id is not readable', 'authenticated', a, 'select user_id from play_time', '42501');
  perform g.expect('anon cannot read', 'anon', null, 'select game_id from play_time', '42501');
  perform g.expect('no direct insert', 'authenticated', a, $q$insert into play_time (game_id, seconds) values ('super-star-party', 99999)$q$, '42501');
  perform g.expect('no direct update', 'authenticated', a, $q$update play_time set seconds = 99999$q$, '42501');
  perform g.expect('no delete', 'authenticated', a, 'delete from play_time', '42501');

  -- show_stats: on by default, anyone reads it, only the owner changes it.
  perform g.eq('on by default', (select count(*) from profiles where show_stats and handle like 'time-%'), 2);
  perform g.eq('anon reads show_stats', g.exec('anon', null, $q$select handle, show_stats from profiles where handle like 'time-%'$q$), 2);
  perform g.eq('a turns stats off', g.exec('authenticated', a, 'update profiles set show_stats = false'), 1);
  perform g.eq('only a changed', (select count(*) from profiles where not show_stats), 1);
  perform g.eq('b cannot change a', g.exec('authenticated', b, $q$update profiles set show_stats = true where handle = 'time-a'$q$), 0);
  perform g.expect('anon cannot change it', 'anon', null, 'update profiles set show_stats = false', '42501');

  -- Deleting the account deletes the play time.
  delete from profiles where id = a;
  delete from auth.users where id = a;
  perform g.eq('play time gone with the account', (select count(*) from play_time where user_id = a), 0);
end;
$$;

drop schema g cascade;

select 'player stats ok';
