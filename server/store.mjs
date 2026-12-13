// @ts-check
// The Supabase-backed store used by the route logic. It takes a client as an argument and imports nothing
// from @supabase/supabase-js: server/supabase.mjs is the only file that creates a client. Each method throws
// on a database error. The error keeps Postgres' code, so a unique-key failure (23505) can be recognised.
// The service-role client bypasses row-level security, so the logic checks ownership itself.

/**
 * @typedef {Submission & { owner_handle: string | null }} PendingSubmission
 */

/**
 * @typedef {object} Profile
 * @property {string} id
 * @property {string} handle
 * @property {string} display_name
 * @property {boolean} is_admin
 * @property {string} created_at
 * @property {string | null} [avatar] Null, 'preset:<id>' or an uploaded picture's address (src/shared/profile-looks.mjs).
 *   Missing until supabase/migrations/0005_profile_looks.sql has run.
 * @property {string | null} [banner] As avatar.
 * @property {boolean} [show_stats] Whether other people see the player's stats (0006_player_stats.sql). On when missing.
 */

/**
 * @typedef {object} Submission
 * @property {string} id
 * @property {string} owner_id
 * @property {string} slug
 * @property {string} name
 * @property {string} description
 * @property {string} how_it_was_made
 * @property {string} play_url
 * @property {string | null} source_url
 * @property {string | null} thumbnail_url
 * @property {number} min_players
 * @property {number} max_players
 * @property {'pending' | 'approved' | 'rejected'} status
 * @property {string | null} review_note
 * @property {string | null} reviewed_by
 * @property {string | null} reviewed_at
 * @property {string} created_at
 * @property {string} updated_at
 */

/**
 * A submission to insert. The owner and the game address are required. The rest default in the database.
 * @typedef {Partial<Submission> & Pick<Submission, 'owner_id' | 'slug'>} NewSubmission
 */

/**
 * @typedef {object} Store
 * @property {(userId: string) => Promise<Profile | null>} getProfile
 * @property {(row: { id: string, handle: string, display_name: string }) => Promise<Profile>} insertProfile
 * @property {(userId: string, patch: { handle?: string, display_name?: string, avatar?: string | null, banner?: string | null }) => Promise<Profile>} updateProfile
 * @property {(userId: string) => Promise<void>} deleteProfile
 * @property {(userId: string) => Promise<boolean>} isAdmin
 * @property {(userId: string) => Promise<void>} deleteAuthUser
 * @property {(ownerId: string) => Promise<Submission[]>} listOwnSubmissions
 * @property {(ownerId: string, id: string) => Promise<Submission | null>} getOwnSubmission
 * @property {(ownerId: string) => Promise<number>} countPending
 * @property {(ownerId: string, iso: string) => Promise<number>} countSince
 * @property {(row: NewSubmission) => Promise<Submission>} insertSubmission
 * @property {(id: string, patch: Partial<Submission>) => Promise<Submission>} updateSubmission
 * @property {(id: string, expected: { status: Submission['status'], updatedAt?: string }, patch: Partial<Submission>) => Promise<Submission | null>} updateSubmissionIf Updates only a row whose status is expected.status and, when expected.updatedAt is given, whose updated_at equals it. Returns null when no row matched.
 * @property {(id: string) => Promise<void>} deleteSubmission
 * @property {() => Promise<PendingSubmission[]>} listPending
 * @property {() => Promise<Submission[]>} listApproved
 * @property {(id: string) => Promise<Submission | null>} getSubmissionById
 * @property {(userId: string, action: string, max: number, windowSeconds: number) => Promise<number>} takeRateLimit Records one
 *   use of action for the user when fewer than max were used in the last windowSeconds, and returns 0. Otherwise records
 *   nothing and returns the seconds until a use frees up. See supabase/migrations/0003_rate_limits.sql.
 * @property {(handle: string) => Promise<Profile | null>} getProfileByHandle
 * @property {(userId: string) => Promise<{ game_id: string, data: unknown }[]>} listGameSaves The player's account saves.
 * @property {(userId: string) => Promise<{ game_id: string, seconds: number }[]>} listPlayTime The player's play time per game.
 */

/**
 * The Supabase client, typed loosely on purpose so this module does not import the package. Only the parts
 * used below are relied on.
 * @typedef {{
 *   from: (table: string) => any,
 *   rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown, error: { message: string, code?: string } | null }>,
 *   auth: { admin: { deleteUser: (id: string) => Promise<{ error: { message: string, code?: string } | null }> } }
 * }} SupabaseLike
 */

/**
 * Turns a Supabase error into an Error that keeps its code.
 * @param {{ message: string, code?: string }} error
 * @returns {Error & { code?: string }}
 */
function toError(error) {
  return Object.assign(new Error(error.message), { code: error.code });
}

/**
 * Returns the data of a Supabase reply, or throws its error.
 * @template T
 * @param {{ data: T, error: { message: string, code?: string } | null }} reply
 * @returns {T}
 */
function unwrap({ data, error }) {
  if (error) throw toError(error);
  return data;
}

/**
 * A pending row with its owner's handle. The embedded profiles object is removed, so no other profile field reaches the
 * caller. A row with no profile gets null.
 * @param {Submission & { profiles?: { handle?: string | null } | null }} row
 * @returns {PendingSubmission}
 */
function pendingRow(row) {
  const { profiles, ...submission } = row;
  return { ...submission, owner_handle: profiles?.handle ?? null };
}

/**
 * Returns the row count of a head-only Supabase query, or throws its error.
 * @param {PromiseLike<{ count: number | null, error: { message: string, code?: string } | null }>} query
 * @returns {Promise<number>}
 */
async function countRows(query) {
  const { count, error } = await query;
  if (error) throw toError(error);
  return count ?? 0;
}

/**
 * @param {SupabaseLike} client
 * @returns {Store}
 */
export function createStore(client) {
  const profiles = () => client.from('profiles');
  const submissions = () => client.from('submissions');

  return {
    async getProfile(userId) {
      return unwrap(await profiles().select('*').eq('id', userId).maybeSingle());
    },

    async insertProfile(row) {
      return unwrap(await profiles().insert(row).select('*').single());
    },

    async updateProfile(userId, patch) {
      return unwrap(await profiles().update(patch).eq('id', userId).select('*').single());
    },

    async deleteProfile(userId) {
      unwrap(await profiles().delete().eq('id', userId));
    },

    async isAdmin(userId) {
      const row = unwrap(await profiles().select('is_admin').eq('id', userId).maybeSingle());
      return row?.is_admin === true;
    },

    async deleteAuthUser(userId) {
      const { error } = await client.auth.admin.deleteUser(userId);
      if (error) throw toError(error);
    },

    async listOwnSubmissions(ownerId) {
      return unwrap(await submissions().select('*').eq('owner_id', ownerId).order('created_at', { ascending: false })) ?? [];
    },

    async getOwnSubmission(ownerId, id) {
      return unwrap(await submissions().select('*').eq('owner_id', ownerId).eq('id', id).maybeSingle());
    },

    async countPending(ownerId) {
      return countRows(submissions().select('id', { count: 'exact', head: true }).eq('owner_id', ownerId).eq('status', 'pending'));
    },

    async countSince(ownerId, iso) {
      return countRows(submissions().select('id', { count: 'exact', head: true }).eq('owner_id', ownerId).gte('created_at', iso));
    },

    async insertSubmission(row) {
      return unwrap(await submissions().insert(row).select('*').single());
    },

    async updateSubmission(id, patch) {
      return unwrap(await submissions().update(patch).eq('id', id).select('*').single());
    },

    async updateSubmissionIf(id, expected, patch) {
      let query = submissions().update(patch).eq('id', id).eq('status', expected.status);
      if (expected.updatedAt !== undefined) query = query.eq('updated_at', expected.updatedAt);
      return unwrap(await query.select('*').maybeSingle());
    },

    async deleteSubmission(id) {
      unwrap(await submissions().delete().eq('id', id));
    },

    async listPending() {
      // submissions has two foreign keys to profiles (owner_id and reviewed_by), so the embed names the owner key.
      const rows = unwrap(await submissions().select('*, profiles!submissions_owner_id_fkey(handle)').eq('status', 'pending').order('created_at', { ascending: true })) ?? [];
      return rows.map(pendingRow);
    },

    async listApproved() {
      return unwrap(await submissions().select('*').eq('status', 'approved').order('created_at', { ascending: true })) ?? [];
    },

    async getSubmissionById(id) {
      return unwrap(await submissions().select('*').eq('id', id).maybeSingle());
    },

    async takeRateLimit(userId, action, max, windowSeconds) {
      const wait = unwrap(await client.rpc('take_rate_limit', {
        p_user: userId,
        p_action: action,
        p_max: max,
        p_window_seconds: windowSeconds,
      }));
      // Fails closed: anything but a whole number of seconds is an error, not a pass.
      if (typeof wait !== 'number' || !Number.isInteger(wait)) throw new Error('take_rate_limit returned no number');
      return wait;
    },

    async getProfileByHandle(handle) {
      return unwrap(await profiles().select('*').eq('handle', handle).maybeSingle());
    },

    async listGameSaves(userId) {
      return unwrap(await client.from('game_saves').select('game_id, data').eq('user_id', userId)) ?? [];
    },

    async listPlayTime(userId) {
      const rows = unwrap(await client.from('play_time').select('game_id, seconds').eq('user_id', userId)) ?? [];
      // bigint arrives as a number or, past 2^53, a string; either way a plain number for the summary.
      return rows.map((/** @type {{ game_id: string, seconds: unknown }} */ r) => ({ game_id: r.game_id, seconds: Number(r.seconds) || 0 }));
    },
  };
}
