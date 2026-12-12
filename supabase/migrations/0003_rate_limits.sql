-- Per-account rate limits for the API routes that write or sign something: thumbnail uploads, handle changes and
-- match tickets. Serverless instances share no memory, so the count lives here.
--
-- The API calls take_rate_limit(user, action, max, window_seconds) with the service role before it does the work. The
-- function returns 0 and records the use when the account has used fewer than max in the last window_seconds.
-- Otherwise it records nothing and returns the whole seconds until the oldest use leaves the window (at least 1),
-- which the API sends as Retry-After. The limits themselves are in server/rate-limit.mjs.
--
-- Each call takes a per-account, per-action advisory lock before it counts, so parallel requests cannot all pass. As
-- with the submission caps, this relies on READ COMMITTED, PostgREST's default. Rows older than the window are
-- deleted on the next call for that account and action, so the table stays small. Deleting the account deletes them.
--
-- Client roles get nothing: no table access and no execute on the function. Only the service role uses either.

create table rate_limit_hits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null
    constraint rate_limit_hits_action check (action in ('thumbnail', 'handle', 'match_ticket')),
  created_at timestamptz not null default now()
);
create index rate_limit_hits_user_action_created_idx on rate_limit_hits (user_id, action, created_at);
alter table rate_limit_hits enable row level security;

revoke all on rate_limit_hits from public, anon, authenticated;
grant select, insert, delete on rate_limit_hits to service_role;

create function take_rate_limit(p_user uuid, p_action text, p_max integer, p_window_seconds integer) returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  since timestamptz;
  used integer;
  oldest timestamptz;
begin
  if p_user is null or p_action is null or p_max is null or p_max < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'take_rate_limit: invalid arguments';
  end if;
  since := now() - make_interval(secs => p_window_seconds);

  perform pg_advisory_xact_lock(hashtext('rate_limit:' || p_action || ':' || p_user::text));

  delete from rate_limit_hits where user_id = p_user and action = p_action and created_at <= since;
  select count(*), min(created_at) into used, oldest from rate_limit_hits where user_id = p_user and action = p_action;

  if used >= p_max then
    return greatest(1, ceil(extract(epoch from (oldest + make_interval(secs => p_window_seconds) - now())))::integer);
  end if;

  insert into rate_limit_hits (user_id, action) values (p_user, p_action);
  return 0;
end;
$$;

-- PostgreSQL grants execute on new functions to PUBLIC, and Supabase to anon and authenticated as well.
revoke all on function take_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function take_rate_limit(uuid, text, integer, integer) to service_role;

-- So the API can call the new function straight away.
notify pgrst, 'reload schema';
