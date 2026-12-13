// @ts-check
// In-game achievement pop-ups: which badges a player has just earned while playing. Pure, so the tests drive it.
//
// The play page reads the player's account rows once when the game starts and treats every badge already earned
// then as old news. From there it works the badges out again from what the visit adds: each save the game sends
// ("tag:save", the whole merged save) and the seconds counted on the play clock. A badge that turns earned is
// announced once, and remembered on this device (per account) so another tab, a reload or a slow write never
// announces it again.

import { PLAY_TIME_BADGES, summarize } from './player-stats.mjs';

/** Pop-ups shown one by one for a single change. More than this at once (a first sign-in on a device that played a
 * lot while signed out) shows these and one more that says how many others there are. */
export const MAX_SHOWN = 3;

/** Badge ids remembered on this device, at most this many (there are 15 today). */
const MAX_REMEMBERED = 200;
const BADGE_ID = /^[a-z0-9-]{1,40}$/;

/** The storage key for one account's announced badges. @param {string} userId */
export const seenKey = (userId) => `tag:badges-seen:${userId}`;

/**
 * Badge ids already announced on this device for this account. Anything unreadable is an empty list.
 * @param {Pick<Storage, 'getItem'> | null} storage @param {string} userId
 * @returns {string[]}
 */
export function readSeen(storage, userId) {
  try {
    const v = JSON.parse(storage?.getItem(seenKey(userId)) ?? '[]');
    return Array.isArray(v) ? v.filter((id) => typeof id === 'string' && BADGE_ID.test(id)).slice(0, MAX_REMEMBERED) : [];
  } catch {
    return [];
  }
}

/**
 * Adds ids to what this device remembers, merged with what another tab may have written since.
 * @param {Pick<Storage, 'getItem' | 'setItem'> | null} storage @param {string} userId @param {string[]} ids
 */
export function rememberSeen(storage, userId, ids) {
  if (!storage || !ids.length) return;
  const all = [...new Set([...readSeen(storage, userId), ...ids])].slice(0, MAX_REMEMBERED);
  try {
    storage.setItem(seenKey(userId), JSON.stringify(all));
  } catch {
    // Storage full or blocked: the pop-up still shows once in this visit.
  }
}

/**
 * @typedef {import('./player-stats.mjs').Badge} Badge
 * @typedef {{ game_id: string, data: unknown }} SaveRow
 * @typedef {{ game_id: string, seconds: unknown }} PlayRow
 */

/**
 * Watches one visit to one game.
 * @param {{
 *   game: string,
 *   saves: SaveRow[],
 *   playTime: PlayRow[] | null,
 *   seen?: string[],
 *   today: () => string,
 * }} options
 *   saves and playTime: the account's rows when the game started. playTime is null when it could not be read
 *   (before the play time migration): badges for play time are then never announced, since there is nothing to
 *   tell an old one from a new one. seen: ids announced on this device before. today: YYYY-MM-DD, as summarize takes.
 */
export function createAchievementWatcher({ game, saves, playTime, seen = [], today }) {
  /** @type {SaveRow[]} */
  let rows = saves.slice();
  /** Seconds counted for this game in this visit, on top of the account's rows. */
  let visitSeconds = 0;
  const skip = new Set(playTime ? [] : PLAY_TIME_BADGES);

  function stats() {
    const base = (playTime ?? []).map((r) => ({ game_id: r.game_id, seconds: Number(r.seconds) || 0 }));
    const mine = base.find((r) => r.game_id === game);
    if (mine) mine.seconds += visitSeconds;
    else if (visitSeconds > 0) base.push({ game_id: game, seconds: visitSeconds });
    return summarize({ saves: rows, playTime: base, today: today() });
  }

  /** Earned now and not announced yet. */
  const announced = new Set(seen);
  for (const b of stats().badges) if (b.earned) announced.add(b.id);

  /** @returns {Badge[]} */
  function fresh() {
    const out = stats().badges.filter((b) => b.earned && !announced.has(b.id) && !skip.has(b.id));
    for (const b of out) announced.add(b.id);
    return out;
  }

  return {
    /** The game sent its whole save. Returns the badges it newly earns. @param {unknown} data @returns {Badge[]} */
    save(data) {
      rows = [...rows.filter((r) => r.game_id !== game), { game_id: game, data }];
      return fresh();
    },
    /** The play clock has counted `seconds` in all this visit. Returns the badges that newly earns. @param {number} seconds */
    played(seconds) {
      if (Number.isFinite(seconds) && seconds > visitSeconds) visitSeconds = Math.floor(seconds);
      return fresh();
    },
    /** Ids earned or announced so far. */
    get announced() {
      return [...announced];
    },
  };
}

/**
 * Splits newly earned badges into the pop-ups to show and how many more there are.
 * @param {Badge[]} badges
 */
export function popUps(badges) {
  return { shown: badges.slice(0, MAX_SHOWN), more: Math.max(0, badges.length - MAX_SHOWN) };
}
