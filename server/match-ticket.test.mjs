// Match tickets: the key comes from the server secret, and tickets check out with WebCrypto the way the game checks
// them (ECDSA P-256, SHA-256, over the ticket's body text). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_TICKET_SECRET, TICKET_MS, holderKey, makeTicket, ticketKey, ticketSecret } from './match-ticket.mjs';

const SECRET = 'service-role-key-for-tests-0123456789';

/** The game's check (Flag Catch src/net/ticket.ts), in short. */
async function check(ticket, jwk, now = Date.now()) {
  const [body, sig] = ticket.split('.');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(sig, 'base64url'), new TextEncoder().encode(body));
  if (!ok) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString());
  return data.e > now ? data : null;
}

test('the ticket key is the same for the same secret, and another for another', () => {
  const a = ticketKey(SECRET);
  const b = ticketKey(SECRET);
  const c = ticketKey(`${SECRET}-other`);
  assert.deepEqual(a.publicJwk, b.publicJwk);
  assert.notDeepEqual(a.publicJwk, c.publicJwk);
  assert.equal(a.publicJwk.kty, 'EC');
  assert.equal(a.publicJwk.crv, 'P-256');
  assert.equal('d' in a.publicJwk, false);
  assert.throws(() => ticketKey(''), /secret/);
});

test('a ticket names the player, checks out with the site key and runs out', async () => {
  const key = ticketKey(SECRET);
  const now = Date.now();
  const { ticket, exp } = makeTicket(key, { handle: 'SkyRacer', userId: 'user-1' }, now);
  assert.equal(exp, now + TICKET_MS);
  const data = await check(ticket, key.publicJwk, now);
  assert.equal(data.v, 1);
  assert.equal(data.h, 'SkyRacer');
  assert.equal(await check(ticket, key.publicJwk, exp + 1), null);
  // Another site key, or a changed name, doesn't check out.
  assert.equal(await check(ticket, ticketKey(`${SECRET}-other`).publicJwk, now), null);
  const forged = Buffer.from(JSON.stringify({ ...data, h: 'Someone' })).toString('base64url');
  assert.equal(await check(`${forged}.${ticket.split('.')[1]}`, key.publicJwk, now), null);
  assert.ok(ticket.length < 600);
});

test('the account tag is the same for one player, differs between players and is not the account id', () => {
  const key = ticketKey(SECRET);
  const tag = (userId) => JSON.parse(Buffer.from(makeTicket(key, { handle: 'x', userId }).ticket.split('.')[0], 'base64url').toString()).u;
  assert.equal(tag('user-1'), tag('user-1'));
  assert.notEqual(tag('user-1'), tag('user-2'));
  assert.equal(tag('user-1').includes('user'), false);
  assert.throws(() => makeTicket(key, { handle: '', userId: 'user-1' }), /username/);
});

test('ticketSecret uses MATCH_TICKET_SECRET when it is set, and the service role key until then', () => {
  const dedicated = 'x'.repeat(MIN_TICKET_SECRET);
  assert.equal(ticketSecret(dedicated, SECRET), dedicated);
  assert.equal(ticketSecret(undefined, SECRET), SECRET);
  assert.equal(ticketSecret('', SECRET), SECRET);
});

test('ticketSecret refuses a MATCH_TICKET_SECRET that is too short, rather than use it or fall back', () => {
  assert.throws(() => ticketSecret('x'.repeat(MIN_TICKET_SECRET - 1), SECRET), /at least 32 characters/);
});

test('a dedicated secret gives a different ticket key from the service role key', () => {
  const dedicated = 'match-ticket-secret-for-tests-0123456789';
  assert.notDeepEqual(ticketKey(ticketSecret(dedicated, SECRET)).publicJwk, ticketKey(ticketSecret(undefined, SECRET)).publicJwk);
});

/** A visit key the way the game makes one (WebCrypto ECDSA P-256), and its public half as the play page passes it. */
async function visitKey() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { pair, x, y, param: `${x}.${y}` };
}

test('given the game\'s key for the visit, the ticket is version 2 and names that key', async () => {
  const key = ticketKey(SECRET);
  const visit = await visitKey();
  const holder = holderKey(visit.param);
  assert.deepEqual(holder, { x: visit.x, y: visit.y });
  const now = Date.now();
  const { ticket } = makeTicket(key, { handle: 'SkyRacer', userId: 'user-1', holder }, now);
  const data = await check(ticket, key.publicJwk, now);
  assert.equal(data.v, 2);
  assert.equal(data.h, 'SkyRacer');
  assert.deepEqual(data.k, { x: visit.x, y: visit.y });
  // The account tag doesn't change with the key.
  const plain = await check(makeTicket(key, { handle: 'SkyRacer', userId: 'user-1' }, now).ticket, key.publicJwk, now);
  assert.equal(data.u, plain.u);
  // The key the ticket names is one the game can check its signatures with.
  const named = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...data.k }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const text = new TextEncoder().encode('fc-join|ABCD|ana|key');
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, visit.pair.privateKey, text);
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, named, sig, text), true);
  // Changing the named key breaks the signature.
  const other = await visitKey();
  const swapped = Buffer.from(JSON.stringify({ ...data, k: { x: other.x, y: other.y } })).toString('base64url');
  assert.equal(await check(`${swapped}.${ticket.split('.')[1]}`, key.publicJwk, now), null);
  assert.ok(ticket.length < 600);
});

test('without a key, or with one that isn\'t a P-256 public key, the ticket stays version 1', async () => {
  const key = ticketKey(SECRET);
  const visit = await visitKey();
  const flip = (c) => (c === 'A' ? 'B' : 'A');
  const offCurve = `${visit.x}.${flip(visit.y[0])}${visit.y.slice(1)}`;
  for (const raw of [null, undefined, '', 'x', visit.x, `${visit.x}.`, `.${visit.y}`, `${visit.x}.${visit.y}.${visit.y}`,
    `${visit.x}=.${visit.y}`, `${visit.x.slice(1)}.${visit.y}`, `${visit.x}.${visit.y}A`, offCurve, `${'A'.repeat(43)}.${'A'.repeat(43)}`,
    `${visit.x}.${visit.y}`.repeat(3), 12, { x: visit.x, y: visit.y }]) {
    assert.equal(holderKey(raw), null, String(raw));
  }
  const now = Date.now();
  const data = await check(makeTicket(key, { handle: 'SkyRacer', userId: 'user-1', holder: holderKey('nonsense') }, now).ticket, key.publicJwk, now);
  assert.equal(data.v, 1);
  assert.equal('k' in data, false);
});
