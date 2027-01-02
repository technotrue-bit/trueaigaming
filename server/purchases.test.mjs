// Paid games: the price list, Stripe webhooks and checkout, and who owns what. No network. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PAID_GAMES, paidGame, priceText } from './paid-games.mjs';
import { applyStripeEvent, canBuy, createMemoryPurchases } from './purchases.mjs';
import { checkoutSession, returnOrigin, verifyWebhook } from './stripe.mjs';

const LIST = { 'flag-catch': { name: 'Flag Pop', cents: 499 } };
const USER = '11111111-2222-3333-4444-555555555555';
const SECRET = 'whsec_test_secret';

function signed(body, t = 1_800_000_000, secret = SECRET) {
  const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${sig}`;
}

function paidCheckout(overrides = {}) {
  return {
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_test_1',
        mode: 'payment',
        payment_status: 'paid',
        client_reference_id: USER,
        metadata: { game_id: 'flag-catch', user_id: USER },
        amount_total: 499,
        currency: 'usd',
        payment_intent: 'pi_1',
        ...overrides,
      },
    },
  };
}

test('nothing is for sale until a game is added on purpose', () => {
  assert.deepEqual(Object.keys(PAID_GAMES), []);
  assert.equal(paidGame('flag-catch'), null);
});

test('paidGame reads only real entries with a sane price', () => {
  assert.deepEqual(paidGame('flag-catch', LIST), { id: 'flag-catch', name: 'Flag Pop', cents: 499 });
  assert.equal(paidGame('toString', LIST), null);
  assert.equal(paidGame(42, LIST), null);
  assert.equal(paidGame('x', { x: { name: 'X', cents: 10 } }), null);
  assert.equal(paidGame('x', { x: { name: 'X', cents: 4.5 } }), null);
  assert.equal(priceText(499), '$4.99');
  assert.equal(priceText(99), '$0.99');
});

test('a correctly signed webhook is accepted, anything else is not', () => {
  const body = JSON.stringify(paidCheckout());
  const now = 1_800_000_000;
  assert.equal(verifyWebhook(body, signed(body, now), SECRET, now)?.id, 'evt_1');
  assert.equal(verifyWebhook(Buffer.from(body), signed(body, now), SECRET, now + 60)?.type, 'checkout.session.completed');
  assert.equal(verifyWebhook(body, signed(body, now, 'whsec_other'), SECRET, now), null, 'wrong secret');
  assert.equal(verifyWebhook(body.replace('499', '1'), signed(body, now), SECRET, now), null, 'changed body');
  assert.equal(verifyWebhook(body, signed(body, now), SECRET, now + 301), null, 'too old');
  assert.equal(verifyWebhook(body, undefined, SECRET, now), null, 'no header');
  assert.equal(verifyWebhook(body, signed(body, now), '', now), null, 'no secret set');
  assert.equal(verifyWebhook('not json', signed('not json', now), SECRET, now), null, 'not json');
});

test('a paid checkout gives the game to the account, once', async () => {
  const store = createMemoryPurchases();
  assert.equal(await applyStripeEvent(store, paidCheckout(), { list: LIST }), 'granted');
  assert.equal(await applyStripeEvent(store, paidCheckout(), { list: LIST }), 'granted');
  assert.equal(store.rows.length, 1, 'a repeated webhook adds no second row');
  assert.deepEqual(await store.listOwned(USER), ['flag-catch']);
  assert.deepEqual(await store.listOwned('someone-else'), []);
});

test('unpaid, unknown or odd checkouts give nothing', async () => {
  const store = createMemoryPurchases();
  for (const o of [
    { payment_status: 'unpaid' },
    { mode: 'subscription' },
    { metadata: { game_id: 'super-star-party' } },
    { client_reference_id: 'not-a-uuid', metadata: { game_id: 'flag-catch' } },
    { amount_total: 0 },
  ]) {
    assert.equal(await applyStripeEvent(store, paidCheckout(o), { list: LIST }), 'ignored', JSON.stringify(o));
  }
  assert.equal(await applyStripeEvent(store, { type: 'customer.created', data: { object: {} } }, { list: LIST }), 'ignored');
  assert.equal(store.rows.length, 0);
});

test('a bank payment that clears later is granted when it clears', async () => {
  const store = createMemoryPurchases();
  const ev = paidCheckout();
  ev.type = 'checkout.session.async_payment_succeeded';
  assert.equal(await applyStripeEvent(store, ev, { list: LIST }), 'granted');
});

test('a full refund locks the game again; a partial one does not', async () => {
  const store = createMemoryPurchases();
  await applyStripeEvent(store, paidCheckout(), { list: LIST });
  const charge = (refunded) => ({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', refunded } } });
  assert.equal(await applyStripeEvent(store, charge(false), { list: LIST }), 'ignored');
  assert.deepEqual(await store.listOwned(USER), ['flag-catch']);
  assert.equal(await applyStripeEvent(store, charge(true), { list: LIST, now: new Date('2027-01-01T00:00:00Z') }), 'refunded');
  assert.deepEqual(await store.listOwned(USER), []);
  assert.equal(store.rows[0].refunded_at, '2027-01-01T00:00:00.000Z');
});

test('canBuy refuses free games and games already owned', async () => {
  const store = createMemoryPurchases();
  assert.deepEqual(await canBuy(store, USER, 'super-star-party', LIST), { ok: false, status: 404, error: 'That game is not for sale' });
  assert.equal((await canBuy(store, USER, 'flag-catch', LIST)).ok, true);
  await applyStripeEvent(store, paidCheckout(), { list: LIST });
  assert.equal((await canBuy(store, USER, 'flag-catch', LIST)).status, 409);
});

test('checkout asks Stripe for the server price and returns only a Stripe address', async () => {
  /** @type {{ url: string, init: RequestInit } | null} */
  let seen = null;
  const reply = (body, status = 200) => async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify(body), { status });
  };
  const args = { secretKey: 'sk_test_x', game: { id: 'flag-catch', name: 'Flag Pop', cents: 499 }, userId: USER, email: 'a@example.com', origin: 'https://trueaigaming.com' };
  const out = await checkoutSession({ ...args, fetchImpl: reply({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }) });
  assert.equal(out.url, 'https://checkout.stripe.com/c/pay/cs_1');
  assert.equal(seen.url, 'https://api.stripe.com/v1/checkout/sessions');
  const form = new URLSearchParams(String(seen.init.body));
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '499');
  assert.equal(form.get('client_reference_id'), USER);
  assert.equal(form.get('metadata[game_id]'), 'flag-catch');
  assert.equal(form.get('payment_intent_data[metadata][user_id]'), USER);
  assert.equal(form.get('success_url'), 'https://trueaigaming.com/play.html?id=flag-catch&bought=1');
  assert.equal(form.get('automatic_tax[enabled]'), null);
  await assert.rejects(checkoutSession({ ...args, fetchImpl: reply({ url: 'https://evil.example/pay' }) }), /no checkout address/);
  await assert.rejects(checkoutSession({ ...args, fetchImpl: reply({ error: { message: 'bad' } }, 400) }), /status 400/);
  await assert.rejects(checkoutSession({ ...args, secretKey: '' }), /STRIPE_SECRET_KEY/);
});

test('players are sent back only to this site or its previews', () => {
  assert.equal(returnOrigin('trueaigaming.com'), 'https://trueaigaming.com');
  assert.equal(returnOrigin('trueaigaming-git-x-true-team2.vercel.app'), 'https://trueaigaming-git-x-true-team2.vercel.app');
  assert.equal(returnOrigin('evil.example'), 'https://trueaigaming.com');
  assert.equal(returnOrigin('trueaigaming.com.evil.example'), 'https://trueaigaming.com');
  assert.equal(returnOrigin(undefined), 'https://trueaigaming.com');
});
