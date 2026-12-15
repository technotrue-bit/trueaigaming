-- Paid games: one row per purchase, so a game bought on the site belongs to the player's account on every device.
--
-- Rows are written only by the server, with the service role, from a Stripe webhook whose signature checked out
-- (api/purchases.ts, server/purchases.mjs). Players can read their own rows and nothing else; no browser can add,
-- change or remove a row. A full refund sets refunded_at, and the game locks again. stripe_session_id is the key, so
-- Stripe sending the same webhook twice adds nothing. source leaves room for an iOS in-app purchase ('apple') or a
-- game given by hand ('gift') later. Deleting the account (auth.users) deletes the rows.
--
-- Safe to run before anything is for sale: with no rows, nothing changes for anyone.

create table game_purchases (
  stripe_session_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  game_id text not null
    constraint game_purchases_game_id check (game_id ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  source text not null default 'stripe'
    constraint game_purchases_source check (source in ('stripe', 'apple', 'gift')),
  payment_intent text,
  amount_cents integer not null
    constraint game_purchases_amount check (amount_cents >= 0),
  currency text not null default 'usd',
  created_at timestamptz not null default now(),
  refunded_at timestamptz
);

create index game_purchases_user on game_purchases (user_id);
create index game_purchases_payment_intent on game_purchases (payment_intent);

alter table game_purchases enable row level security;

revoke all on game_purchases from public, anon, authenticated;
grant all on game_purchases to service_role;
grant select (game_id, source, created_at, refunded_at) on game_purchases to authenticated;

create policy game_purchases_select_own on game_purchases
  for select to authenticated using (user_id = auth.uid());

notify pgrst, 'reload schema';
