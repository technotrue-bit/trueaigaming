-- Profile looks: a profile picture (avatar) and a banner on each player's public profile, /u/<handle>.
--
-- Each column holds null (nothing chosen), 'preset:<id>' (one of the game-art presets the site ships, listed in
-- src/shared/profile-looks.mjs) or the address of a picture the player uploaded. Uploads go to the public Blob store
-- under avatars/ or banners/, and only the API writes them, after checking the file's type and size. The checks below
-- hold every writer, the service role included, to those shapes, so no other kind of address can reach a profile page.
--
-- Anyone may read both columns, as with the handle and display name. No client role may write them: the account page
-- changes them through /api/profile, which validates the value first. (authenticated keeps its update grant on
-- display_name only.)
--
-- Run this in the Supabase SQL Editor. Until it has run, the API's look routes answer 500 and the profile pages show
-- the plain look; nothing else changes.

alter table profiles
  add column avatar text
    constraint profiles_avatar_format check (
      avatar is null
      or avatar ~ '^preset:[a-z0-9-]{1,40}$'
      or (avatar ~ '^https://[a-z0-9-]+\.public\.blob\.vercel-storage\.com/avatars/[A-Za-z0-9._-]{1,120}$')),
  add column banner text
    constraint profiles_banner_format check (
      banner is null
      or banner ~ '^preset:[a-z0-9-]{1,40}$'
      or (banner ~ '^https://[a-z0-9-]+\.public\.blob\.vercel-storage\.com/banners/[A-Za-z0-9._-]{1,120}$'));

grant select (avatar, banner) on profiles to anon, authenticated;

notify pgrst, 'reload schema';
