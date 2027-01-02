// @ts-check
// The games that cost money to play on this site, and what each costs. This is the only list the server charges from:
// the checkout route never takes a price from the browser. public/games.json carries the same price as `priceCents`,
// so pages can show it and lock the game; scripts/paywall.test.mjs fails when the two lists disagree.
//
// Empty, so nothing is for sale and every game plays as before. To put a game behind the paywall, add it here and give
// its games.json entry the same priceCents (see docs/paywall-launch.md).

/**
 * @typedef {object} PaidGame
 * @property {string} name What the receipt and the checkout page call it.
 * @property {number} cents The price in US cents, a whole number from 50 (Stripe's smallest charge) to 9999.
 */

/** @type {Readonly<Record<string, PaidGame>>} */
export const PAID_GAMES = Object.freeze({});

/** Smallest and largest price accepted, in cents. */
export const MIN_CENTS = 50;
export const MAX_CENTS = 9999;

/**
 * The paid game with this id, or null when the id isn't one (free games, unknown ids, anything that isn't a string).
 * @param {unknown} id
 * @param {Readonly<Record<string, PaidGame>>} [list] For tests.
 * @returns {(PaidGame & { id: string }) | null}
 */
export function paidGame(id, list = PAID_GAMES) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(list, id)) return null;
  const g = list[id];
  if (!g || typeof g.name !== 'string' || !Number.isInteger(g.cents) || g.cents < MIN_CENTS || g.cents > MAX_CENTS) return null;
  return { id, name: g.name, cents: g.cents };
}

/**
 * A price in cents as people read it: 499 -> "$4.99".
 * @param {number} cents
 * @returns {string}
 */
export function priceText(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}
