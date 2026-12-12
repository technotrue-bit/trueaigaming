import type { IncomingMessage, ServerResponse } from 'node:http';
import { requireUser } from '../server/auth.mjs';
import { send } from '../server/http.mjs';
import { holderKey, makeTicket, ticketKey, ticketSecret } from '../server/match-ticket.mjs';
import { ensureProfile } from '../server/profiles.mjs';
import { retryAfterHeader, takeSlot } from '../server/rate-limit.mjs';
import { createStore } from '../server/store.mjs';
import { serviceClient } from '../server/supabase.mjs';

/* Thin wrapper. A signed-in player's match ticket for online games (server/match-ticket.mjs), with the key games check
   it with. `?k=x.y` is the game's own public key for this visit, which the ticket then names (version 2). This file is
   the only place that reads the environment. */

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'GET' });
  if (process.env.SUBMISSIONS_ENABLED !== 'true') return send(res, 503, { ok: false, error: 'Submissions are not open yet' });

  const url = process.env.SUPABASE_URL ?? '';
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !anonKey || !serviceKey) return send(res, 500, { ok: false, error: 'Server is not set up' });

  try {
    const auth = await requireUser(req, { url, anonKey });
    if (!('user' in auth)) return send(res, auth.status, { ok: false, error: auth.error });
    const store = createStore(serviceClient({ url, serviceKey }));
    const slot = await takeSlot(store, auth.user.id, 'match_ticket');
    if (!slot.ok) return send(res, slot.status, { ok: false, error: slot.error }, retryAfterHeader(slot));
    // The name on the ticket is the profile's username, which also carries the 13 and up check.
    const profile = await ensureProfile(store, auth.user);
    if (!profile.ok) return send(res, profile.status, { ok: false, error: profile.error });
    // MATCH_TICKET_SECRET when set, otherwise the service role key. A set but too short secret throws, so the reply is 500.
    const key = ticketKey(ticketSecret(process.env.MATCH_TICKET_SECRET, serviceKey));
    // Without a key (an older game), or with one that isn't a P-256 key, the ticket is version 1 as before.
    const holder = holderKey(new URL(req.url ?? '/', 'http://localhost').searchParams.get('k'));
    const { ticket, exp } = makeTicket(key, { handle: profile.value.handle, userId: auth.user.id, holder });
    return send(res, 200, { ok: true, ticket, exp, key: key.publicJwk });
  } catch (err) {
    console.error('match-ticket: request failed', err);
    return send(res, 500, { ok: false, error: 'Something went wrong, try again' });
  }
}
