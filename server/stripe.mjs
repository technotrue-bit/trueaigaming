// @ts-check
// The two things the site needs from Stripe to sell a game, with plain fetch and Node crypto and no Stripe package:
//
// - checkoutSession: starts a Stripe Checkout page for one game and one signed-in player. The price comes from
//   server/paid-games.mjs, never from the browser. The player's account id rides along as client_reference_id and in
//   metadata, so the webhook knows whose account gets the game.
// - verifyWebhook: checks the Stripe-Signature header on a webhook, so only Stripe can say a game was paid for.
//
// Card details never touch this site: the player pays on Stripe's own page (checkout.stripe.com).

import { createHmac, timingSafeEqual } from 'node:crypto';

/** How old a webhook's signed time may be, in seconds. Stripe's own libraries use the same five minutes. */
export const WEBHOOK_TOLERANCE_S = 300;

/** Where the player comes back to after paying or giving up. Anything else falls back to the live site. */
const RETURN_HOSTS = [/^trueaigaming\.com$/, /^www\.trueaigaming\.com$/, /^[a-z0-9-]+-true-team2\.vercel\.app$/, /^localhost(:\d+)?$/];
export const LIVE_ORIGIN = 'https://trueaigaming.com';

/**
 * The origin to send the player back to: the site they started from when it is this site or one of its preview
 * builds, otherwise the live site. The Host header is only trusted that far.
 * @param {unknown} host
 * @returns {string}
 */
export function returnOrigin(host) {
  if (typeof host !== 'string') return LIVE_ORIGIN;
  const h = host.toLowerCase();
  if (!RETURN_HOSTS.some((re) => re.test(h))) return LIVE_ORIGIN;
  return h.startsWith('localhost') ? `http://${h}` : `https://${h}`;
}

/**
 * Starts a Stripe Checkout page for one game. Resolves with the page's address, which is always on
 * checkout.stripe.com; anything else throws, so the browser is never sent somewhere unexpected.
 * @param {{
 *   secretKey: string,
 *   game: { id: string, name: string, cents: number },
 *   userId: string,
 *   email?: string,
 *   origin: string,
 *   automaticTax?: boolean,
 *   fetchImpl?: typeof fetch,
 * }} args
 * @returns {Promise<{ url: string, id: string }>}
 */
export async function checkoutSession({ secretKey, game, userId, email = '', origin, automaticTax = false, fetchImpl = fetch }) {
  if (!secretKey) throw new Error('STRIPE_SECRET_KEY is not set');
  const back = `${origin}/play.html?id=${encodeURIComponent(game.id)}`;
  const form = new URLSearchParams({
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(game.cents),
    'line_items[0][price_data][product_data][name]': game.name,
    client_reference_id: userId,
    'metadata[game_id]': game.id,
    'metadata[user_id]': userId,
    // Refunds arrive as charges, which carry the payment's metadata, not the checkout's.
    'payment_intent_data[metadata][game_id]': game.id,
    'payment_intent_data[metadata][user_id]': userId,
    success_url: `${back}&bought=1`,
    cancel_url: back,
  });
  if (email) form.set('customer_email', email);
  if (automaticTax) form.set('automatic_tax[enabled]', 'true');

  const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const data = /** @type {{ url?: unknown, id?: unknown, error?: { message?: unknown } } | null} */ (await res.json().catch(() => null));
  if (!res.ok) throw new Error(`Stripe checkout failed with status ${res.status}: ${String(data?.error?.message ?? '')}`);
  const url = typeof data?.url === 'string' ? data.url : '';
  let host = '';
  try {
    const u = new URL(url);
    host = u.protocol === 'https:' ? u.host : '';
  } catch {
    host = '';
  }
  if (host !== 'checkout.stripe.com') throw new Error('Stripe returned no checkout address');
  return { url, id: typeof data?.id === 'string' ? data.id : '' };
}

/**
 * Checks a webhook's Stripe-Signature header against the raw body and the endpoint's signing secret. Returns the
 * parsed event, or null when the signature is missing, wrong or too old, or the body isn't JSON.
 * @param {Buffer | string} rawBody Exactly as received: a re-serialized body would not match.
 * @param {unknown} header
 * @param {string} secret The endpoint's whsec_... signing secret.
 * @param {number} [nowS] Seconds since 1970, for tests.
 * @returns {{ id: string, type: string, data: { object: Record<string, unknown> } } | null}
 */
export function verifyWebhook(rawBody, header, secret, nowS = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof header !== 'string' || header.length > 2000) return null;
  let t = NaN;
  /** @type {string[]} */
  const sigs = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2).map((s) => s.trim());
    if (k === 't') t = Number(v);
    else if (k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '')) sigs.push(v);
  }
  if (!Number.isInteger(t) || sigs.length === 0 || Math.abs(nowS - t) > WEBHOOK_TOLERANCE_S) return null;
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const expected = createHmac('sha256', secret).update(`${t}.`).update(body).digest();
  if (!sigs.some((s) => timingSafeEqual(Buffer.from(s, 'hex'), expected))) return null;
  try {
    const event = JSON.parse(body.toString('utf8'));
    if (typeof event?.id !== 'string' || typeof event?.type !== 'string' || typeof event?.data?.object !== 'object' || event.data.object === null) return null;
    return event;
  } catch {
    return null;
  }
}
