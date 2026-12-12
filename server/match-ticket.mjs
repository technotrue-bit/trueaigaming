// @ts-check
// Match tickets for online games (Flag Catch). A ticket is the signed-in player's username, signed by the site, good
// for a few hours: the play page hands it to the game, and every other phone in a room checks it with the site's
// public key before showing the name. So the only names players see are real TrueAIGaming usernames, and the game
// never sees a sign-in. Plain Node crypto, no dependencies.
//
// Every phone in a room is shown every ticket, so a ticket on its own could be copied and shown again by someone else.
// The game therefore makes a key for each visit and hands the play page its public half; the ticket then names that
// key (version 2, "k"), and the game signs what it says in a room with the private half, which never leaves the page.
// A copied ticket is no use without it. A request without a key (an older game) still gets a version 1 ticket.
//
// The signing key (ECDSA P-256) is worked out from MATCH_TICKET_SECRET, a secret used for nothing else, so it can be
// changed without touching database access, and the other way round. Until that is set, it is worked out from the
// Supabase service role key, as it was before. When the secret changes, every ticket is simply renewed: the play page
// hands the game the new public key with each ticket.
import { createECDH, createPrivateKey, createPublicKey, hkdfSync, sign } from 'node:crypto';

/** How long a ticket works. The play page asks for a new one well before. */
export const TICKET_MS = 6 * 3600 * 1000;

/** The order of the P-256 curve; a private key is a number from 1 to N - 1. */
const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');

/**
 * @typedef {object} TicketKey
 * @property {import('node:crypto').KeyObject} privateKey
 * @property {{ kty: 'EC', crv: 'P-256', x: string, y: string }} publicJwk What the game checks tickets with.
 * @property {Buffer} tagKey Turns an account id into a short tag that isn't the id.
 */

/** @param {Buffer} b */
const b64u = (b) => b.toString('base64url');

/**
 * Shortest MATCH_TICKET_SECRET accepted. The public key is handed to every player, so the secret behind it must be too
 * long to guess offline. `openssl rand -base64 48` gives 64 characters.
 */
export const MIN_TICKET_SECRET = 32;

/**
 * The secret the ticket key is worked out from: MATCH_TICKET_SECRET when it is set, otherwise the service role key. A
 * MATCH_TICKET_SECRET that is set but too short throws, so a weak value is noticed rather than used or silently skipped.
 * @param {string | undefined} dedicated MATCH_TICKET_SECRET.
 * @param {string} serviceKey SUPABASE_SERVICE_ROLE_KEY.
 * @returns {string}
 */
export function ticketSecret(dedicated, serviceKey) {
  if (typeof dedicated === 'string' && dedicated !== '') {
    if (dedicated.length < MIN_TICKET_SECRET) throw new Error(`MATCH_TICKET_SECRET must be at least ${MIN_TICKET_SECRET} characters`);
    return dedicated;
  }
  return serviceKey;
}

/** @type {{ secret: string, key: TicketKey } | null} */
let memo = null;

/**
 * The site's ticket key, from the server secret.
 * @param {string} secret
 * @returns {TicketKey}
 */
export function ticketKey(secret) {
  if (typeof secret !== 'string' || secret.length < 16) throw new Error('A server secret is needed to sign match tickets');
  if (memo?.secret === secret) return memo.key;
  // 48 bytes taken down to the curve's range: as good as uniform.
  const raw = Buffer.from(hkdfSync('sha256', secret, 'trueaigaming', 'match-ticket-v1', 48));
  const d = (BigInt(`0x${raw.toString('hex')}`) % (N - 1n)) + 1n;
  const dBuf = Buffer.from(d.toString(16).padStart(64, '0'), 'hex');
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(dBuf);
  const pub = ecdh.getPublicKey();
  const x = b64u(pub.subarray(1, 33));
  const y = b64u(pub.subarray(33, 65));
  const privateKey = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x, y, d: b64u(dBuf) }, format: 'jwk' });
  const tagKey = Buffer.from(hkdfSync('sha256', secret, 'trueaigaming', 'match-player-tag-v1', 32));
  const key = { privateKey, publicJwk: /** @type {const} */ ({ kty: 'EC', crv: 'P-256', x, y }), tagKey };
  memo = { secret, key };
  return key;
}

/** One coordinate of a P-256 point: 32 bytes, base64url without padding. */
const COORD = /^[A-Za-z0-9_-]{43}$/;

/**
 * The game's public key for this visit, as the play page passes it (`x.y`, the point's coordinates in base64url), or
 * null when there is none or it isn't a P-256 public key.
 * @param {unknown} raw
 * @returns {{ x: string, y: string } | null}
 */
export function holderKey(raw) {
  if (typeof raw !== 'string' || raw.length > 100) return null;
  const parts = raw.split('.');
  if (parts.length !== 2 || !COORD.test(parts[0]) || !COORD.test(parts[1])) return null;
  const [x, y] = parts;
  try {
    // Throws for a point that isn't on the curve.
    createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
  } catch {
    return null;
  }
  return { x, y };
}

/**
 * A ticket for one player: `body.signature`, both base64url. The body holds the username (h), a short tag for the
 * account (u, so a room can spot the same player twice without learning the account id), when it runs out (e) and,
 * given the game's key for this visit (see holderKey), that key (k, version 2), so only that page can use it.
 * @param {TicketKey} key
 * @param {{ handle: string, userId: string, holder?: { x: string, y: string } | null }} who
 * @param {number} [now]
 * @returns {{ ticket: string, exp: number }}
 */
export function makeTicket(key, { handle, userId, holder = null }, now = Date.now()) {
  if (typeof handle !== 'string' || !handle) throw new Error('A username is needed for a match ticket');
  const exp = now + TICKET_MS;
  const u = b64u(Buffer.from(hkdfSync('sha256', key.tagKey, '', userId, 9)));
  const data = holder ? { v: 2, h: handle, u, e: exp, k: { x: holder.x, y: holder.y } } : { v: 1, h: handle, u, e: exp };
  const body = b64u(Buffer.from(JSON.stringify(data)));
  const signature = sign('sha256', Buffer.from(body), { key: key.privateKey, dsaEncoding: 'ieee-p1363' });
  return { ticket: `${body}.${b64u(signature)}`, exp };
}
