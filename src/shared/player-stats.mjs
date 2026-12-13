// @ts-check
// A player's stats and badges, worked out from what their account already keeps: each game's account save
// (game_saves, today only Flag Pop's) and the time the play page counted in each game (play_time). Pure, so the
// account page (the player's own rows), the public stats route (server/stats.mjs) and the tests share one copy.
//
// The summary holds numbers and ids only, never the save itself: a save also holds per-device ids, which stay private.
// Flag Pop's save shape is set by the game (src/progress.ts in the Flag-Catch repo); every field is read defensively,
// so a save from an older or newer game version gives zeros rather than an error.

/**
 * Games whose play time an account keeps. The same list as the play_time_game check in
 * supabase/migrations/0006_player_stats.sql. Aurora's World is a game for young children and never touches accounts.
 */
export const PLAY_TIME_GAMES = ['flag-catch', 'super-star-party'];

/** Names of the games above, as players know them. */
/** @type {Record<string, string>} */
export const GAME_NAMES = { 'flag-catch': 'Flag Pop', 'super-star-party': 'Super Star Party' };

/** Flag Pop's worlds and their names. Each world has up to three stars. */
export const FLAG_POP_WORLDS = {
  home: 'Home Isle',
  reef: 'Ring Reef',
  bluffs: 'Bumpy Bluffs',
  frost: 'Frost Floe',
  lagoon: 'Deep Lagoon',
  storm: 'Storm Spire',
  dunes: 'Rust Dunes',
  lava: 'Lava Loop',
  timberlands: 'Autumn Timberlands',
  snowpeak: 'Snow Peak Village',
  harbor: 'Coastal Harbor City',
};

/** Flag Pop's animals and their names. */
export const FLAG_POP_ANIMALS = {
  lion: 'Rally Lion',
  penguin: 'Surf Penguin',
  croc: 'Ski Croc',
  bird: 'Moto Bird',
  eagle: 'Sky Eagle',
  mammoth: 'Dozer Mammoth',
  wolf: 'Turbo Wolf',
  shark: 'Jet Shark',
  goldfish: 'Bowl Goldfish',
  panther: 'Dash Panther',
  flyfish: 'Glide Fish',
  bat: 'Night Bat',
  frog: 'Pogo Frog',
  axolotl: 'Heli Axolotl',
  raven: 'Jet Raven',
  turtle: 'Tank Turtle',
};

/** Stars a player can win in Flag Pop: three on each world. */
export const MAX_STARS = Object.keys(FLAG_POP_WORLDS).length * 3;

/** Mastery points for each level, as in the game's mastery.ts: level 1 at 0, up to level 7. */
const MASTERY_LEVELS = [0, 250, 700, 1400, 2500, 4000, 6000];
export const MAX_MASTERY = MASTERY_LEVELS.length;

/** Points at which the last world opens (Lava Loop), from the game's unlock track. */
const ALL_WORLDS_AT = 3850;

/** The most devices a save is read for, as in the game. A bigger table is cut, never trusted. */
const MAX_DEVICES = 64;
const ID = /^[a-z0-9]{1,24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @typedef {object} FlagPopStats
 * @property {number} points
 * @property {number} played
 * @property {number} wins
 * @property {number} bestScore Best match points on any world.
 * @property {string | null} bestWorld The world of that score.
 * @property {number} stars
 * @property {{ streak: number, best: number, last: string }} daily
 * @property {{ animal: string, level: number } | null} topAnimal The animal with the most mastery.
 * @property {number} mastered Animals at the top mastery level.
 */

/**
 * @typedef {object} Badge
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {boolean} earned
 * @property {number} have How far along, capped at goal.
 * @property {number} goal
 */

/**
 * @typedef {object} PlayerStats
 * @property {number} seconds Time played in every game.
 * @property {{ game: string, seconds: number }[]} games Play time per game, most first.
 * @property {FlagPopStats | null} flagPop Null when there is no Flag Pop save.
 * @property {{ current: number, best: number }} daily current is 0 when the run has lapsed.
 * @property {Badge[]} badges
 */

/** A whole, positive, finite count, or 0. @param {unknown} n */
const count = (n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Own, well-formed entries of a table, at most `max`. @param {unknown} v @param {number} [max] */
function entries(v, max = 256) {
  if (!isObject(v)) return [];
  return Object.entries(v)
    .filter(([k]) => ID.test(k) && !(k in Object.prototype))
    .slice(0, max);
}

/** @param {number} points */
function masteryLevel(points) {
  let level = 1;
  for (let i = 1; i < MASTERY_LEVELS.length; i++) if (points >= MASTERY_LEVELS[i]) level = i + 1;
  return level;
}

/** @param {number} bits */
const starBits = (bits) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);

/**
 * Flag Pop's numbers from its account save. Totals are sums of the per-device tallies, as in the game; a save from
 * before device tallies keeps them at the top.
 * @param {unknown} raw
 * @returns {FlagPopStats}
 */
export function flagPopStats(raw) {
  const r = isObject(raw) ? raw : {};
  let points = 0;
  let played = 0;
  let wins = 0;
  const dev = entries(r.dev, MAX_DEVICES);
  if (dev.length) {
    for (const [, t] of dev) {
      if (!isObject(t)) continue;
      points += count(t.points);
      played += count(t.played);
      wins += count(t.wins);
    }
  } else {
    points = count(r.points);
    played = count(r.played);
    wins = count(r.wins);
  }

  let bestScore = 0;
  /** @type {string | null} */
  let bestWorld = null;
  for (const [world, score] of entries(r.best)) {
    if (count(score) > bestScore) {
      bestScore = count(score);
      bestWorld = world;
    }
  }

  let stars = 0;
  for (const [world, bits] of entries(r.stars)) if (world in FLAG_POP_WORLDS) stars += starBits(count(bits) & 7);

  const d = isObject(r.daily) ? r.daily : {};
  const last = typeof d.last === 'string' && DAY.test(d.last) ? d.last : '';
  const streak = last ? count(d.streak) : 0;
  const daily = { streak, best: Math.max(count(d.best), streak), last: streak ? last : '' };

  /** @type {Map<string, number>} */
  const mastery = new Map();
  for (const [, per] of entries(r.mx, MAX_DEVICES)) {
    for (const [animal, n] of entries(per)) mastery.set(animal, (mastery.get(animal) ?? 0) + count(n));
  }
  /** @type {{ animal: string, level: number } | null} */
  let topAnimal = null;
  let topPoints = 0;
  let mastered = 0;
  for (const [animal, n] of mastery) {
    if (masteryLevel(n) >= MAX_MASTERY) mastered++;
    if (n > topPoints && animal in FLAG_POP_ANIMALS) {
      topPoints = n;
      topAnimal = { animal, level: masteryLevel(n) };
    }
  }

  return { points, played, wins, bestScore, bestWorld, stars: Math.min(stars, MAX_STARS), daily, topAnimal, mastered };
}

/** The UTC date `days` before `today` (YYYY-MM-DD). @param {string} today @param {number} days */
function daysBefore(today, days) {
  const t = Date.parse(`${today}T12:00:00Z`);
  return new Date(t - days * 86400000).toISOString().slice(0, 10);
}

/**
 * Whether a daily run that last cleared `last` still stands on `today`. The game counts days on the player's own
 * clock, which may be a day either side of the server's, so a run stands while its last day is no more than two
 * days back: cleared yesterday, still to play today.
 * @param {string} last @param {string} today
 */
export function streakStands(last, today) {
  return DAY.test(last) && DAY.test(today) && last >= daysBefore(today, 2);
}

/**
 * Every badge, earned or not, in the order they show.
 * @param {{ flagPop: FlagPopStats | null, seconds: number, gamesPlayed: number }} s
 * @returns {Badge[]}
 */
export function badges({ flagPop, seconds, gamesPlayed }) {
  const f = flagPop;
  /** @type {[string, string, string, number, number][]} id, name, description, have, goal */
  const rows = [
    ['first-match', 'First match', 'Play a match of Flag Pop', f?.played ?? 0, 1],
    ['first-win', 'First win', 'Win a match of Flag Pop', f?.wins ?? 0, 1],
    ['regular', 'Regular', 'Play 50 matches of Flag Pop', f?.played ?? 0, 50],
    ['champion', 'Champion', 'Win 100 matches of Flag Pop', f?.wins ?? 0, 100],
    ['points-1k', 'Point collector', 'Earn 1,000 points in Flag Pop', f?.points ?? 0, 1000],
    ['world-traveler', 'World traveler', 'Earn enough points to open every Flag Pop world', f?.points ?? 0, ALL_WORLDS_AT],
    ['daily-3', 'On a roll', 'Clear the Daily Flag 3 days in a row', f?.daily.best ?? 0, 3],
    ['daily-7', 'Week warrior', 'Clear the Daily Flag 7 days in a row', f?.daily.best ?? 0, 7],
    ['daily-30', 'Unstoppable', 'Clear the Daily Flag 30 days in a row', f?.daily.best ?? 0, 30],
    ['stars-10', 'Star hunter', 'Win 10 stars in Flag Pop', f?.stars ?? 0, 10],
    ['stars-all', 'All the stars', `Win all ${MAX_STARS} stars in Flag Pop`, f?.stars ?? 0, MAX_STARS],
    ['master', 'Animal master', `Take an animal to mastery level ${MAX_MASTERY}`, f?.mastered ?? 0, 1],
    ['hour-1', 'Settling in', 'Play for an hour on TrueAIGaming', Math.floor(seconds / 60), 60],
    ['hours-10', 'Dedicated', 'Play for 10 hours on TrueAIGaming', Math.floor(seconds / 60), 600],
    ['explorer', 'Explorer', 'Play two different games', gamesPlayed, 2],
  ];
  return rows.map(([id, name, description, have, goal]) => ({ id, name, description, earned: have >= goal, have: Math.min(have, goal), goal }));
}

/**
 * One icon for each badge, by id: text only, so nothing loads. Shared by the profile pages and the in-game pop-up.
 * @type {Record<string, string>}
 */
export const BADGE_ICONS = {
  'first-match': '🏁',
  'first-win': '🏆',
  regular: '🎯',
  champion: '👑',
  'points-1k': '💰',
  'world-traveler': '🧭',
  'daily-3': '🔥',
  'daily-7': '📅',
  'daily-30': '⚡',
  'stars-10': '⭐',
  'stars-all': '🌟',
  master: '🐾',
  'hour-1': '⏱️',
  'hours-10': '⌛',
  explorer: '🗺️',
};

/** Badges that need the account's play time, so they can't be judged when it can't be read. */
export const PLAY_TIME_BADGES = ['hour-1', 'hours-10', 'explorer'];

/** At least this long in a game to count as having played it for Explorer. */
const PLAYED_SECONDS = 60;

/**
 * The whole summary from a player's rows.
 * @param {{ saves: { game_id: string, data: unknown }[], playTime: { game_id: string, seconds: unknown }[], today: string }} rows
 *   today: the date it is now, YYYY-MM-DD (UTC on the server, the same on the page so both agree).
 * @returns {PlayerStats}
 */
export function summarize({ saves, playTime, today }) {
  const games = playTime
    .filter((row) => PLAY_TIME_GAMES.includes(row.game_id) && count(row.seconds) > 0)
    .map((row) => ({ game: row.game_id, seconds: count(row.seconds) }))
    .sort((a, b) => b.seconds - a.seconds);
  const seconds = games.reduce((n, g) => n + g.seconds, 0);
  const save = saves.find((row) => row.game_id === 'flag-catch');
  const flagPop = save ? flagPopStats(save.data) : null;
  const daily = {
    current: flagPop && streakStands(flagPop.daily.last, today) ? flagPop.daily.streak : 0,
    best: flagPop?.daily.best ?? 0,
  };
  // A game counts as played with a minute on the clock, or with a Flag Pop match from before the clock existed.
  const played = new Set(games.filter((g) => g.seconds >= PLAYED_SECONDS).map((g) => g.game));
  if (flagPop && flagPop.played > 0) played.add('flag-catch');
  return { seconds, games, flagPop, daily, badges: badges({ flagPop, seconds, gamesPlayed: played.size }) };
}

/**
 * A duration in words a player reads at a glance: "45 min", "3 h 20 min", "120 h".
 * @param {number} seconds
 */
export function formatPlayTime(seconds) {
  const minutes = Math.floor(count(seconds) / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours >= 100 || rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
