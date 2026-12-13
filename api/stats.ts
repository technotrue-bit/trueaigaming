import type { IncomingMessage, ServerResponse } from 'node:http';
import { send } from '../server/http.mjs';
import { publicStats } from '../server/stats.mjs';
import { createStore } from '../server/store.mjs';
import { serviceClient } from '../server/supabase.mjs';

/* Thin wrapper. GET /api/stats?handle=<handle>: a player's public stats for /u/<handle>. No sign-in needed, the same
   as the profile itself. The rules live in server/stats.mjs. Replies are cached at the edge for a minute, so a busy
   profile costs a few reads a minute at most. This file is the only place that reads the environment. */

/** Edge cache for a reply anyone may see. A player who just turned stats off is hidden within a minute or so. */
const PUBLIC_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=120';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'GET' });
  if (process.env.SUBMISSIONS_ENABLED !== 'true') return send(res, 503, { ok: false, error: 'Submissions are not open yet' });

  const url = process.env.SUPABASE_URL ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !serviceKey) return send(res, 500, { ok: false, error: 'Server is not set up' });

  try {
    const handle = new URL(req.url ?? '/', 'http://localhost').searchParams.get('handle') ?? '';
    const result = await publicStats(createStore(serviceClient({ url, serviceKey })), handle, new Date());
    if (!result.ok) return send(res, result.status, { ok: false, error: result.error }, { 'Cache-Control': PUBLIC_CACHE });
    return send(res, 200, { ok: true, ...result.value }, { 'Cache-Control': PUBLIC_CACHE });
  } catch (err) {
    console.error('stats: request failed', err);
    return send(res, 500, { ok: false, error: 'Something went wrong, try again' });
  }
}
