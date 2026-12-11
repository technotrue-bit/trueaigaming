// @ts-check
// Per-account limits for the API routes that write or sign something: thumbnail uploads, handle changes and match
// tickets. The uses are counted in the database (supabase/migrations/0003_rate_limits.sql), so the limit holds across
// every serverless instance. The store is an argument, so tests pass a fake. Nothing here reads the environment.

/**
 * @typedef {'thumbnail' | 'handle' | 'match_ticket'} RateAction
 * @typedef {{ ok: true } | { ok: false, status: 429, error: string, retryAfter: number }} SlotResult
 */

const DAY_SECONDS = 24 * 3600;

/**
 * How many uses each action allows per account in its window. Generous for a real person, low enough that a script
 * cannot fill the public Blob store, churn handles or mint tickets in bulk.
 * @type {Readonly<Record<RateAction, { max: number, windowSeconds: number, error: string }>>}
 */
export const LIMITS = Object.freeze({
  // Each upload is a public file of up to 1 MB that stays in the Blob store.
  thumbnail: { max: 20, windowSeconds: DAY_SECONDS, error: 'You have uploaded a lot of images today. Try again tomorrow.' },
  // Handles are public addresses (/u/<handle>), so rapid changes would let one account hold or cycle many of them.
  handle: { max: 10, windowSeconds: DAY_SECONDS, error: 'You have changed your handle a lot today. Try again tomorrow.' },
  // The play page asks for one each time an online game loads, and again every few hours while it stays open.
  match_ticket: { max: 60, windowSeconds: 3600, error: 'Too many requests. Try again in a few minutes.' },
});

/** PostgREST's code for a function it cannot find: the migration has not been applied yet. */
const MISSING_FUNCTION = 'PGRST202';

/**
 * Takes one use of `action` for the account. Returns ok, or 429 with the error to show and the seconds to wait.
 *
 * If the database has no take_rate_limit function yet (the migration has not been run), the use is allowed and the
 * problem is logged, so deploying this before the migration leaves the routes working as they did before. Any other
 * database failure throws, and the route answers 500, so an outage never turns the limit off.
 * @param {{ takeRateLimit: import('./store.mjs').Store['takeRateLimit'] }} store
 * @param {string} userId
 * @param {RateAction} action
 * @param {{ log?: (message: string) => void }} [options]
 * @returns {Promise<SlotResult>}
 */
export async function takeSlot(store, userId, action, { log = (message) => console.error(message) } = {}) {
  const limit = LIMITS[action];
  /** @type {number} */
  let wait;
  try {
    wait = await store.takeRateLimit(userId, action, limit.max, limit.windowSeconds);
  } catch (err) {
    if (typeof err === 'object' && err !== null && /** @type {{ code?: unknown }} */ (err).code === MISSING_FUNCTION) {
      log('rate-limit: take_rate_limit is missing, so no limit applies. Run supabase/migrations/0003_rate_limits.sql.');
      return { ok: true };
    }
    throw err;
  }
  if (wait <= 0) return { ok: true };
  return { ok: false, status: 429, error: limit.error, retryAfter: wait };
}

/**
 * The Retry-After header for a refused slot.
 * @param {{ retryAfter?: number }} result
 * @returns {Record<string, string>}
 */
export function retryAfterHeader(result) {
  return typeof result.retryAfter === 'number' ? { 'Retry-After': String(result.retryAfter) } : {};
}
