// @ts-check
// Who owns which paid game. A purchase is one row in game_purchases (supabase/migrations/0007_game_purchases.sql),
// written only here, with the service role, from a Stripe webhook whose signature checked out. Players can read their
// own rows; nobody can write them from a browser. A full refund marks the row refunded, and the game locks again.
//
// The logic takes a small store as an argument, so tests use createMemoryPurchases() and never touch the network.

import { paidGame } from './paid-games.mjs';

/**
 * @typedef {object} PurchaseRow
 * @property {string} user_id
 * @property {string} game_id
 * @property {string} source 'stripe' for a web purchase. Room for 'apple' (an iOS in-app purchase) or 'gift' later.
 * @property {string} stripe_session_id
 * @property {string | null} payment_intent
 * @property {number} amount_cents
 * @property {string} currency
 * @property {string | null} [refunded_at]
 */

/**
 * @typedef {object} PurchaseStore
 * @property {(userId: string) => Promise<string[]>} listOwned Ids of the games the player owns and hasn't been refunded for.
 * @property {(row: PurchaseRow) => Promise<void>} recordPurchase Adds the row. The same Stripe checkout twice changes nothing.
 * @property {(paymentIntent: string, iso: string) => Promise<number>} markRefunded How many rows it marked.
 */

/**
 * The Supabase-backed store. Takes the service-role client (server/supabase.mjs).
 * @param {{ from: (table: string) => any }} client
 * @returns {PurchaseStore}
 */
export function createPurchaseStore(client) {
  const table = () => client.from('game_purchases');
  /** @param {{ error: { message: string, code?: string } | null }} reply */
  const check = ({ error }) => {
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
  };
  return {
    async listOwned(userId) {
      const reply = await table().select('game_id').eq('user_id', userId).is('refunded_at', null);
      check(reply);
      return [...new Set((reply.data ?? []).map((/** @type {{ game_id: string }} */ r) => r.game_id))];
    },
    async recordPurchase(row) {
      // Stripe sends a webhook again when it isn't sure it arrived, so the checkout id is the row's key.
      check(await table().upsert(row, { onConflict: 'stripe_session_id', ignoreDuplicates: true }));
    },
    async markRefunded(paymentIntent, iso) {
      const reply = await table().update({ refunded_at: iso }).eq('payment_intent', paymentIntent).is('refunded_at', null).select('game_id');
      check(reply);
      return (reply.data ?? []).length;
    },
  };
}

/**
 * The same store in memory, for tests.
 * @param {PurchaseRow[]} [seed]
 * @returns {PurchaseStore & { rows: PurchaseRow[] }}
 */
export function createMemoryPurchases(seed = []) {
  /** @type {PurchaseRow[]} */
  const rows = seed.map((r) => ({ refunded_at: null, ...r }));
  return {
    rows,
    async listOwned(userId) {
      return [...new Set(rows.filter((r) => r.user_id === userId && !r.refunded_at).map((r) => r.game_id))];
    },
    async recordPurchase(row) {
      if (rows.some((r) => r.stripe_session_id === row.stripe_session_id)) return;
      rows.push({ refunded_at: null, ...row });
    },
    async markRefunded(paymentIntent, iso) {
      let n = 0;
      for (const r of rows) {
        if (r.payment_intent === paymentIntent && !r.refunded_at) {
          r.refunded_at = iso;
          n++;
        }
      }
      return n;
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {unknown} v */
const str = (v) => (typeof v === 'string' ? v : '');

/**
 * Applies one verified Stripe event. Returns what it did, for the log. Events it doesn't use are ignored, so Stripe
 * gets a 200 and stops sending them.
 * @param {PurchaseStore} store
 * @param {{ type: string, data: { object: Record<string, unknown> } }} event Already checked by verifyWebhook.
 * @param {{ now?: Date, list?: Parameters<typeof paidGame>[1] }} [opts]
 * @returns {Promise<'granted' | 'refunded' | 'ignored'>}
 */
export async function applyStripeEvent(store, event, { now = new Date(), list } = {}) {
  const o = event.data.object;
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    // A bank payment can complete the checkout before the money arrives; it is granted on async_payment_succeeded.
    if (o.mode !== 'payment' || o.payment_status !== 'paid') return 'ignored';
    const meta = /** @type {Record<string, unknown>} */ (typeof o.metadata === 'object' && o.metadata !== null ? o.metadata : {});
    const userId = str(o.client_reference_id) || str(meta.user_id);
    const game = paidGame(meta.game_id, list);
    const amount = typeof o.amount_total === 'number' ? o.amount_total : 0;
    if (!UUID.test(userId) || !game || amount <= 0 || !str(o.id)) return 'ignored';
    await store.recordPurchase({
      user_id: userId,
      game_id: game.id,
      source: 'stripe',
      stripe_session_id: str(o.id),
      payment_intent: str(o.payment_intent) || null,
      amount_cents: amount,
      currency: str(o.currency) || 'usd',
    });
    return 'granted';
  }
  if (event.type === 'charge.refunded') {
    // Only a full refund takes the game back; a partial one (say, a goodwill credit) leaves it.
    if (o.refunded !== true || !str(o.payment_intent)) return 'ignored';
    const n = await store.markRefunded(str(o.payment_intent), now.toISOString());
    return n > 0 ? 'refunded' : 'ignored';
  }
  return 'ignored';
}

/**
 * Whether a checkout may start: the game is for sale and the player doesn't own it yet.
 * @param {PurchaseStore} store
 * @param {string} userId
 * @param {unknown} gameId
 * @param {Parameters<typeof paidGame>[1]} [list]
 * @returns {Promise<{ ok: true, game: { id: string, name: string, cents: number } } | { ok: false, status: number, error: string }>}
 */
export async function canBuy(store, userId, gameId, list) {
  const game = paidGame(gameId, list);
  if (!game) return { ok: false, status: 404, error: 'That game is not for sale' };
  if ((await store.listOwned(userId)).includes(game.id)) return { ok: false, status: 409, error: 'You already own this game' };
  return { ok: true, game };
}
