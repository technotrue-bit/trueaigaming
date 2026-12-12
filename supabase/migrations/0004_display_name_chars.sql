-- Display names: no control characters, no invisible marks that reverse or hide text, and no spaces at either end.
-- This is the rule validateDisplayName applies (src/shared/submission-rules.mjs). The sign-up form and the API already
-- use it, but a signed-in user may also update their own display_name straight through the Supabase API (see the
-- grant in 0001), which skips both. This check holds that path, and the service role, to the same rule, so a name
-- such as one starting with U+202E (right-to-left override) cannot reach profiles, game pages or /llms-full.txt.
--
-- Refused: U+0001-U+001F and U+007F-U+009F (control characters), U+061C, U+200E and U+200F (direction marks), U+200B
-- (zero-width space), U+2028 and U+2029 (line and paragraph separators), U+202A-U+202E (direction embeddings and
-- overrides), U+2066-U+2069 (direction isolates) and U+FEFF (byte-order mark). U+200D (zero-width joiner) stays
-- allowed, because emoji such as family and flag sequences need it.
--
-- NOT VALID: rows saved before this rule are not checked, so the migration cannot fail on one. Any later update of such
-- a row must pass. To list them: select id, handle from profiles where not (<the check below>);
alter table profiles add constraint profiles_display_name_chars check (
  display_name = btrim(display_name)
  and display_name !~ '[\u0001-\u001f\u007f-\u009f؜​‎‏  ‪-‮⁦-⁩﻿]'
) not valid;
