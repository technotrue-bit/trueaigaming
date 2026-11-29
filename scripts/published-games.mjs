// @ts-check
// Published games: approved submission rows (from Supabase, or a fixture file for build checks) become Game entries
// for the build. Nothing here reads process.env: the build passes the environment in. The Supabase client loads only
// when the default row source runs, so tests and disabled builds never import it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateSubmission } from '../src/shared/submission-rules.mjs';

/**
 * @typedef {import('./seo.mjs').Game} Game
 * @typedef {Game & { external: true }} ExternalGame
 * @typedef {{ url: string, serviceKey: string }} SupabaseConfig
 */

const PLACEHOLDER_THUMBNAIL = '/thumbs/placeholder.png';
const MISSING_SUPABASE = 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when SUBMISSIONS_ENABLED=true';

/**
 * Maps a row's snake_case columns to the camelCase shape validateSubmission takes. A value that is not an object is
 * returned unchanged, so validateSubmission refuses it.
 * @param {unknown} row
 * @returns {unknown}
 */
function rowInput(row) {
  if (typeof row !== 'object' || row === null) return row;
  const r = /** @type {Record<string, unknown>} */ (row);
  return {
    name: r.name,
    slug: r.slug,
    description: r.description,
    howItWasMade: r.how_it_was_made,
    playUrl: r.play_url,
    sourceUrl: r.source_url,
    thumbnailUrl: r.thumbnail_url,
    minPlayers: r.min_players,
    maxPlayers: r.max_players,
  };
}

/**
 * The slug as written in the row, for error messages only. Empty when the row has no text slug.
 * @param {unknown} row
 */
function rawSlug(row) {
  const slug = typeof row === 'object' && row !== null ? /** @type {Record<string, unknown>} */ (row).slug : undefined;
  return typeof slug === 'string' ? slug : '';
}

/**
 * The owner's profile from the row's embedded profiles(handle, display_name) (the embed names the owner key, because submissions has two keys to profiles), or {} when there is none.
 * @param {unknown} row
 * @returns {{ handle?: unknown, display_name?: unknown }}
 */
function profileOf(row) {
  const profile = /** @type {{ profiles?: unknown }} */ (row).profiles;
  return typeof profile === 'object' && profile !== null ? profile : {};
}

/**
 * One approved row as a Game. The row is checked with validateSubmission first, and a row that fails throws, so the
 * build never drops a game silently. The Game takes the checked values, not the raw row. When blobHost is set, a
 * thumbnail on any other host makes the row invalid, so the build fails rather than publish it.
 * @param {unknown} row
 * @param {{ blobHost?: string }} [options]
 * @returns {ExternalGame}
 */
export function submissionToGame(row, options = {}) {
  const checked = validateSubmission(rowInput(row), options);
  if (!checked.ok) throw new Error(`Published submission "${rawSlug(row)}" is invalid: ${checked.error}`);
  const fields = checked.value;

  const profile = profileOf(row);
  const displayName = typeof profile.display_name === 'string' ? profile.display_name.trim() : '';
  const handle = typeof profile.handle === 'string' ? profile.handle.trim() : '';
  const author = displayName || handle;
  if (!author) throw new Error(`Published submission "${fields.slug}" has no author`);

  return {
    id: fields.slug,
    name: fields.name,
    description: fields.description,
    playUrl: fields.playUrl,
    thumbnail: fields.thumbnailUrl ?? PLACEHOLDER_THUMBNAIL,
    thumbSize: { width: 1280, height: 720 },
    status: 'live',
    repo: fields.sourceUrl ?? undefined,
    howItWasMade: fields.howItWasMade,
    minPlayers: fields.minPlayers,
    maxPlayers: fields.maxPlayers,
    author,
    external: true,
  };
}

/**
 * Approved rows with the owner's handle and display name, as the Supabase reply { data, error, count }. The exact
 * count lets rowsFromReply catch a server-side row cap. Used only when SUBMISSIONS_ENABLED is 'true' and no
 * PUBLISHED_GAMES_JSON file is set. The client module is imported here, so it never loads during tests.
 * @param {SupabaseConfig} config
 * @returns {Promise<unknown>}
 */
async function fetchApprovedRows({ url, serviceKey }) {
  const { serviceClient } = await import('../server/supabase.mjs');
  const { data, error, count } = await serviceClient({ url, serviceKey })
    .from('submissions')
    .select('slug, name, description, how_it_was_made, play_url, source_url, thumbnail_url, min_players, max_players, profiles!submissions_owner_id_fkey(handle, display_name)', { count: 'exact' })
    .eq('status', 'approved')
    .order('created_at', { ascending: true });
  return { data, error, count };
}

/**
 * The rows from a Supabase reply. An error, a null body, or fewer rows than the reported count throws, so a game
 * is never dropped without an error.
 * @param {unknown} reply
 * @returns {unknown[]}
 */
/**
 * The text of a Supabase (or fetch) error, including a cause when one is present, so a build log
 * can show why "fetch failed" (DNS, TLS, a reset connection) instead of only that phrase.
 * @param {unknown} error
 */
export function formatSubmissionError(error) {
  if (error == null) return 'unknown error';
  if (typeof error !== 'object') return String(error);
  const parts = [];
  const seen = new Set();
  const add = (value) => {
    if (value == null || value === '') return;
    const text = String(value);
    if (seen.has(text)) return;
    seen.add(text);
    parts.push(text);
  };
  const obj = /** @type {{ message?: unknown, code?: unknown, details?: unknown, hint?: unknown, cause?: unknown }} */ (error);
  add(obj.message);
  add(obj.code);
  add(obj.details);
  add(obj.hint);
  let cause = obj.cause;
  for (let depth = 0; cause && depth < 4; depth++) {
    if (typeof cause !== 'object') {
      add(cause);
      break;
    }
    const c = /** @type {{ message?: unknown, code?: unknown, cause?: unknown }} */ (cause);
    add(c.message);
    add(c.code);
    cause = c.cause;
  }
  return parts.length ? parts.join(': ') : String(error);
}

/** Network failures that are worth retrying. A permission or validation error is not retried. */
export function isTransientFetchError(error) {
  return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR|socket|network/i.test(formatSubmissionError(error));
}

const retryPause = (/** @type {number} */ attempt) => new Promise((resolve) => setTimeout(resolve, 800 * 2 ** (attempt - 1)));

/**
 * Calls fetchRows up to four times when the failure looks like a brief network problem.
 * Permission errors and other application errors fail on the first reply.
 * @param {() => Promise<unknown>} run
 * @param {{ wait?: (attempt: number) => Promise<unknown> }} [options]
 */
export async function fetchRowsWithRetry(run, { wait = retryPause } = {}) {
  const attempts = 4;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const reply = await run();
      const error = reply && typeof reply === 'object' ? /** @type {{ error?: unknown }} */ (reply).error : null;
      if (error && isTransientFetchError(error) && attempt < attempts) {
        await wait(attempt);
        continue;
      }
      return reply;
    } catch (err) {
      if (isTransientFetchError(err) && attempt < attempts) {
        await wait(attempt);
        continue;
      }
      throw err;
    }
  }
  // Unreachable: the loop always returns or throws, but TypeScript in the editor is happier this way.
  throw new Error('Could not load approved submissions: retries exhausted');
}

function rowsFromReply(reply) {
  const { data, error, count } = /** @type {{ data?: unknown, error?: { message?: unknown } | null, count?: unknown }} */ (reply ?? {});
  if (error) throw new Error(`Could not load approved submissions: ${formatSubmissionError(error)}`);
  if (data === null) throw new Error('Could not load approved submissions: the reply had no data');
  if (!Array.isArray(data)) throw new Error('Published submissions must be an array of rows');
  if (typeof count !== 'number') throw new Error('Could not load approved submissions: the reply had no row count');
  if (data.length < count) throw new Error(`Could not load approved submissions: got ${data.length} of ${count} rows`);
  return data;
}

/**
 * Every approved submission as a Game, for the build. Returns [] unless SUBMISSIONS_ENABLED is 'true'.
 * Rows come from the file named by PUBLISHED_GAMES_JSON when it is set, otherwise from fetchRows, which gets the
 * Supabase URL and service key and returns a reply { data, error, count }. PUBLISHED_GAMES_JSON is for build checks
 * only: with VERCEL_ENV 'production' the loader throws instead of reading it. A reply with an error, no data, or fewer
 * rows than its count throws. A bad row, or a slug that collides with games.json or with another row, throws.
 * BLOB_PUBLIC_HOST, when set, is the one host a thumbnail may use, and a row with another host throws.
 * @param {{
 *   env: Record<string, string | undefined>,
 *   fetchRows?: (config: SupabaseConfig) => Promise<unknown>,
 *   existingIds?: Iterable<string>,
 *   retryWait?: (attempt: number) => Promise<unknown>,
 * }} options
 * @returns {Promise<ExternalGame[]>}
 */
export async function loadPublishedGames({ env, fetchRows = fetchApprovedRows, existingIds = [], retryWait = retryPause }) {
  if (env.SUBMISSIONS_ENABLED !== 'true') return [];

  /** @type {unknown} */
  let rows;
  if (env.PUBLISHED_GAMES_JSON) {
    if (env.VERCEL_ENV === 'production') throw new Error('PUBLISHED_GAMES_JSON must not be set in production');
    rows = JSON.parse(readFileSync(resolve(env.PUBLISHED_GAMES_JSON), 'utf8'));
  } else {
    const url = env.SUPABASE_URL;
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) throw new Error(MISSING_SUPABASE);
    rows = rowsFromReply(await fetchRowsWithRetry(() => fetchRows({ url, serviceKey }), { wait: retryWait }));
  }
  if (!Array.isArray(rows)) throw new Error('Published submissions must be an array of rows');

  const taken = new Set(existingIds);
  const seen = new Set();
  /** @type {ExternalGame[]} */
  const games = [];
  for (const row of rows) {
    const game = submissionToGame(row, { blobHost: env.BLOB_PUBLIC_HOST });
    if (taken.has(game.id)) throw new Error(`Submission slug "${game.id}" collides with a games.json id`);
    if (seen.has(game.id)) throw new Error(`Submission slug "${game.id}" appears more than once`);
    seen.add(game.id);
    games.push(game);
  }
  return games;
}
