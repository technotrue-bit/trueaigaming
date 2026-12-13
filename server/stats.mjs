// @ts-check
// A player's public stats for /u/<handle> (api/stats.ts). Anyone may ask, signed in or not, so the reply holds only the
// summary from src/shared/player-stats.mjs: numbers and badge ids, never a save, a device id or the account id. A player
// who turned stats off on their account page gets { hidden: true } and nothing is read. Results are
// { ok: true, value } or { ok: false, status, error }.
import { summarize } from '../src/shared/player-stats.mjs';
import { validateHandle } from '../src/shared/submission-rules.mjs';

/**
 * @typedef {import('./store.mjs').Store} Store
 * @typedef {import('../src/shared/player-stats.mjs').PlayerStats} PlayerStats
 * @typedef {{ ok: true, value: { hidden: true } | { hidden: false, stats: PlayerStats } } | { ok: false, status: number, error: string }} StatsResult
 */

const NOT_FOUND = 'No player with that handle';

/**
 * @param {Store} store
 * @param {unknown} handle as given in the address
 * @param {Date} now
 * @returns {Promise<StatsResult>}
 */
export async function publicStats(store, handle, now) {
  const checked = validateHandle(handle);
  if (!checked.ok) return { ok: false, status: 404, error: NOT_FOUND };
  const profile = await store.getProfileByHandle(checked.value);
  if (!profile) return { ok: false, status: 404, error: NOT_FOUND };
  if (profile.show_stats === false) return { ok: true, value: { hidden: true } };
  const [saves, playTime] = await Promise.all([store.listGameSaves(profile.id), store.listPlayTime(profile.id)]);
  return { ok: true, value: { hidden: false, stats: summarize({ saves, playTime, today: now.toISOString().slice(0, 10) }) } };
}
