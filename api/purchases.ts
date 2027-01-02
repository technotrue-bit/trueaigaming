import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireUser, requireVerified } from '../server/auth.mjs';
import { InvalidJson, PayloadTooLarge, readBody, readJson, send } from '../server/http.mjs';
import { applyStripeEvent, canBuy, createPurchaseStore } from '../server/purchases.mjs';
import { checkoutSession, returnOrigin, verifyWebhook } from '../server/stripe.mjs';
import { serviceClient } from '../server/supabase.mjs';

/* Thin wrapper, one route so the site stays within its function count. The rules live in server/purchases.mjs and
   server/stripe.mjs; this file is the only place that reads the environment. Everything answers 503 until
   PAYWALL_ENABLED is 'true' (docs/paywall-launch.md), so nothing here does anything on the live site yet.

     GET  /api/purchases                 the signed-in player's paid games: { ok, owned: ['flag-catch'] }
     POST /api/purchases  { game }       starts a Stripe Checkout page for that game: { ok, url }
     POST /api/purchases?from=stripe     Stripe's webhook: a paid checkout gives the game, a full refund takes it back */

const WEBHOOK_MAX_BYTES = 256 * 1024;

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'GET, POST' });
  if (process.env.PAYWALL_ENABLED !== 'true') return send(res, 503, { ok: false, error: "Payments aren't set up yet" });

  const url = process.env.SUPABASE_URL ?? '';
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !anonKey || !serviceKey) return send(res, 500, { ok: false, error: 'Server is not set up' });
  const store = createPurchaseStore(serviceClient({ url, serviceKey }));
  const from = new URL(req.url ?? '/', 'http://localhost').searchParams.get('from');

  try {
    if (req.method === 'POST' && from === 'stripe') {
      const secret = process.env.STRIPE_WEBHOOK_SECRET ?? '';
      if (!secret) return send(res, 500, { ok: false, error: 'Server is not set up' });
      const event = verifyWebhook(await readBody(req, WEBHOOK_MAX_BYTES), req.headers['stripe-signature'], secret);
      if (!event) return send(res, 400, { ok: false, error: 'Bad signature' });
      const done = await applyStripeEvent(store, event);
      console.log(`purchases: ${event.type} ${event.id} -> ${done}`);
      return send(res, 200, { ok: true, done });
    }

    if (req.method === 'GET') {
      const auth = await requireUser(req, { url, anonKey });
      if (!('user' in auth)) return send(res, auth.status, { ok: false, error: auth.error });
      return send(res, 200, { ok: true, owned: await store.listOwned(auth.user.id) });
    }

    // A verified email, so the receipt and a lost-account claim have somewhere to go.
    const auth = await requireVerified(req, { url, anonKey });
    if (!('user' in auth)) return send(res, auth.status, { ok: false, error: auth.error });
    const body = (await readJson(req, 2048)) as { game?: unknown } | null;
    const check = await canBuy(store, auth.user.id, body?.game);
    if (!check.ok) return send(res, check.status, { ok: false, error: check.error });
    const secretKey = process.env.STRIPE_SECRET_KEY ?? '';
    if (!secretKey) return send(res, 503, { ok: false, error: "Payments aren't set up yet" });
    const session = await checkoutSession({
      secretKey,
      game: check.game,
      userId: auth.user.id,
      email: auth.user.email,
      origin: returnOrigin(req.headers['x-forwarded-host'] ?? req.headers.host),
      automaticTax: process.env.STRIPE_AUTOMATIC_TAX === 'true',
    });
    return send(res, 200, { ok: true, url: session.url });
  } catch (err) {
    if (err instanceof PayloadTooLarge) return send(res, 413, { ok: false, error: 'Request is too large' });
    if (err instanceof InvalidJson) return send(res, 400, { ok: false, error: 'Request is not valid JSON' });
    console.error('purchases: request failed', err);
    return send(res, 500, { ok: false, error: 'Something went wrong, try again' });
  }
}
