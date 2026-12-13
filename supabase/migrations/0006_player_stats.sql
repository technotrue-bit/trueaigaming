-- Player stats on profiles: time played in each game, and a switch for showing stats on the public profile.
--
-- play_time: one row per player per game, the seconds the play page counted while the game was on screen. The page
-- adds time with add_play_time(game, seconds) using the player's own session, about once a minute and when the tab
-- is hidden. The function never adds more than the wall-clock time since the row last changed (and at most two
-- minutes a call), so a page sending made-up numbers can't claim more time than really passed. Players read their
-- own rows only; other people see only the totals that /api/stats works out, and only when show_stats is on.
-- Deleting the account (auth.users) deletes the rows.
--
-- Aurora's World, a game for young children, is not listed and never will be: it never touches accounts.
--
-- profiles.show_stats: on by default. The account page has a switch for it; the player updates the column with their
-- own session (profiles_update_own already limits updates to their own row).

create table play_time (
  user_id uuid not null references auth.users (id) on delete cascade,
  game_id text not null
    constraint play_time_game check (game_id in ('flag-catch', 'super-star-party')),
  seconds bigint not null default 0
    constraint play_time_seconds_positive check (seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);

alter table play_time enable row level security;

-- Start from nothing, then grant back only reads of the player's own rows. Writes go through add_play_time only.
revoke all on play_time from public, anon, authenticated;
grant all on play_time to service_role;
grant select (game_id, seconds, updated_at) on play_time to authenticated;

create policy play_time_select_own on play_time
  for select to authenticated using (user_id = auth.uid());

-- Most seconds one call may add, so a lost minute or two is the worst a dropped tab can do.
create function add_play_time(p_game text, p_seconds integer) returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  total bigint;
begin
  if uid is null then
    raise exception 'add_play_time: not signed in' using errcode = '42501';
  end if;
  if p_game is null or p_seconds is null or p_seconds < 1 then
    raise exception 'add_play_time: invalid arguments' using errcode = '22023';
  end if;

  -- The first call opens the row with what it says, up to two minutes. Every later call adds no more than has
  -- passed since the row last changed. updated_at moves on every call, so calling fast adds nothing.
  insert into play_time as t (user_id, game_id, seconds)
  values (uid, p_game, least(p_seconds, 120))
  on conflict (user_id, game_id) do update
    set seconds = t.seconds + least(p_seconds, 120, greatest(0, floor(extract(epoch from (now() - t.updated_at))))::integer),
        updated_at = now()
  returning seconds into total;
  return total;
end;
$$;

-- PostgreSQL grants execute on new functions to PUBLIC, and Supabase to anon and authenticated as well.
revoke all on function add_play_time(text, integer) from public, anon, authenticated;
grant execute on function add_play_time(text, integer) to authenticated, service_role;

alter table profiles add column show_stats boolean not null default true;
grant select (show_stats) on profiles to anon, authenticated;
grant update (show_stats) on profiles to authenticated;

-- So the API and pages can use the new table, column and function straight away.
notify pgrst, 'reload schema';
