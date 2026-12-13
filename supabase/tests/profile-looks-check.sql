-- Checks for supabase/migrations/0005_profile_looks.sql. Run as a superuser after the shim and every migration.
-- Every failed assertion raises an exception. The last statement prints "profile looks ok".
\set ON_ERROR_STOP on
set client_min_messages = warning;

create schema l;

-- Runs sql as a role (as the given user for authenticated) and fails unless it raises SQLSTATE state.
create function l.expect(label text, who text, uid uuid, sql text, state text) returns void
language plpgsql as $$
declare
  got_state text;
  got_msg text;
begin
  begin
    if uid is not null then perform set_config('request.jwt.claims', json_build_object('sub', uid)::text, true); end if;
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

-- Runs sql as a role and returns the number of rows it touched or returned.
create function l.run(who text, sql text) returns bigint
language plpgsql as $$
declare
  n bigint;
begin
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

create function l.eq(label text, got bigint, want bigint) returns void
language plpgsql as $$
begin
  if got is distinct from want then raise exception 'FAIL %: expected % but got %', label, want, got; end if;
end;
$$;

insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-0000000000d1', 'looks-a@example.com');
insert into profiles (id, handle, display_name) values ('aaaaaaaa-0000-0000-0000-0000000000d1', 'looks-a', 'Looks A');

do $$
declare
  a constant uuid := 'aaaaaaaa-0000-0000-0000-0000000000d1';
  upload_a constant text := 'https://abc123.public.blob.vercel-storage.com/avatars/avatar-x1Y2.webp';
  upload_b constant text := 'https://abc123.public.blob.vercel-storage.com/banners/banner-x1Y2.webp';
begin
  perform l.eq('new profile has no avatar', (select count(*) from profiles where id = a and avatar is null and banner is null), 1);

  -- The shapes the API writes, through the service role.
  perform l.eq('preset avatar', l.run('service_role', format($q$update profiles set avatar = 'preset:mammoth' where id = %L$q$, a)), 1);
  perform l.eq('preset banner', l.run('service_role', format($q$update profiles set banner = 'preset:neon' where id = %L$q$, a)), 1);
  perform l.eq('uploaded avatar', l.run('service_role', format($q$update profiles set avatar = %L where id = %L$q$, upload_a, a)), 1);
  perform l.eq('uploaded banner', l.run('service_role', format($q$update profiles set banner = %L where id = %L$q$, upload_b, a)), 1);
  perform l.eq('cleared', l.run('service_role', format($q$update profiles set avatar = null, banner = null where id = %L$q$, a)), 1);

  -- Anything else is refused, the service role included.
  perform l.expect('avatar from another site', 'service_role', null,
    format($q$update profiles set avatar = 'https://evil.example/a.png' where id = %L$q$, a), '23514');
  perform l.expect('avatar with javascript:', 'service_role', null,
    format($q$update profiles set avatar = 'javascript:alert(1)' where id = %L$q$, a), '23514');
  perform l.expect('banner upload in the avatar column', 'service_role', null,
    format($q$update profiles set avatar = %L where id = %L$q$, upload_b, a), '23514');
  perform l.expect('avatar upload in the banner column', 'service_role', null,
    format($q$update profiles set banner = %L where id = %L$q$, upload_a, a), '23514');
  perform l.expect('submission thumbnail as avatar', 'service_role', null,
    format($q$update profiles set avatar = 'https://abc123.public.blob.vercel-storage.com/thumbnails/t.png' where id = %L$q$, a), '23514');
  perform l.expect('blob host with a path trick', 'service_role', null,
    format($q$update profiles set avatar = 'https://abc123.public.blob.vercel-storage.com/avatars/../x' where id = %L$q$, a), '23514');
  perform l.expect('preset with capitals', 'service_role', null,
    format($q$update profiles set avatar = 'preset:Mammoth' where id = %L$q$, a), '23514');
  perform l.expect('empty string', 'service_role', null,
    format($q$update profiles set banner = '' where id = %L$q$, a), '23514');

  -- Browser roles read both columns and write neither.
  perform l.eq('anon reads looks', l.run('anon', $q$select handle, display_name, avatar, banner from profiles where handle = 'looks-a'$q$), 1);
  perform l.eq('authenticated reads looks', l.run('authenticated', $q$select avatar, banner from profiles where handle = 'looks-a'$q$), 1);
  perform l.expect('A sets own avatar directly', 'authenticated', a,
    format($q$update profiles set avatar = 'preset:mammoth' where id = %L$q$, a), '42501');
  perform l.expect('A sets own banner directly', 'authenticated', a,
    format($q$update profiles set banner = 'preset:neon' where id = %L$q$, a), '42501');
  perform l.expect('anon sets avatar', 'anon', null, $q$update profiles set avatar = 'preset:mammoth'$q$, '42501');
end;
$$;

drop schema l cascade;
delete from profiles where handle = 'looks-a';
delete from auth.users where email = 'looks-a@example.com';

select 'profile looks ok';
