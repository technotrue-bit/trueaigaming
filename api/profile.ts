import type { IncomingMessage, ServerResponse } from 'node:http';
import { del, put } from '@vercel/blob';
import { requireUser } from '../server/auth.mjs';
import { hookRebuild, rebuildForClient } from '../server/deploy.mjs';
import { InvalidJson, PayloadTooLarge, readBody, readJson, send } from '../server/http.mjs';
import { removeUploads, setLooks, uploadLook } from '../server/profile-looks.mjs';
import { deleteAccount, ensureProfile, setHandle } from '../server/profiles.mjs';
import { retryAfterHeader } from '../server/rate-limit.mjs';
import { createStore } from '../server/store.mjs';
import { serviceClient } from '../server/supabase.mjs';
import { MAX_LOOK_BYTES } from '../src/shared/profile-looks.mjs';

/* Thin wrapper. The rules live in server/profiles.mjs. This file is the only place that reads the environment. */

const MAX_BODY_BYTES = 1024;
const METHODS = ['GET', 'POST', 'PUT', 'DELETE'];

function handleFrom(body: unknown): unknown {
  return typeof body === 'object' && body !== null ? (body as { handle?: unknown }).handle : undefined;
}

/** True when a POST body asks for a profile look (avatar or banner) instead of a handle. */
function wantsLooks(body: unknown): boolean {
  return typeof body === 'object' && body !== null && !('handle' in body) && ('avatar' in body || 'banner' in body);
}

/** The picture kind from PUT /api/profile?kind=avatar|banner. */
function kindFrom(req: IncomingMessage): string | null {
  return new URL(req.url ?? '/', 'http://localhost').searchParams.get('kind');
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? '';
  if (!METHODS.includes(method)) return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: METHODS.join(', ') });
  if (process.env.SUBMISSIONS_ENABLED !== 'true') return send(res, 503, { ok: false, error: 'Submissions are not open yet' });

  const url = process.env.SUPABASE_URL ?? '';
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !anonKey || !serviceKey) return send(res, 500, { ok: false, error: 'Server is not set up' });

  try {
    const auth = await requireUser(req, { url, anonKey });
    if (!('user' in auth)) return send(res, auth.status, { ok: false, error: auth.error });
    const store = createStore(serviceClient({ url, serviceKey }));
    // Uploaded profile pictures share the public store with game thumbnails. Without the token, uploads answer 500 and
    // old pictures are simply not deleted.
    const blobToken = process.env.THUMBNAIL_BLOB_READ_WRITE_TOKEN ?? '';
    const deleteImage = blobToken ? (address: string) => del(address, { token: blobToken }) : undefined;

    if (method === 'GET') {
      const result = await ensureProfile(store, auth.user);
      if (!result.ok) return send(res, result.status, { ok: false, error: result.error });
      return send(res, 200, { ok: true, profile: result.value });
    }

    if (method === 'POST') {
      let body: unknown;
      try {
        body = await readJson(req, MAX_BODY_BYTES);
      } catch (err) {
        if (err instanceof PayloadTooLarge) return send(res, 413, { ok: false, error: 'Too large' });
        if (err instanceof InvalidJson) return send(res, 400, { ok: false, error: 'Invalid JSON' });
        throw err;
      }
      const result = wantsLooks(body)
        ? await setLooks({ store, user: auth.user, input: body, deleteImage })
        : await setHandle(store, auth.user, handleFrom(body));
      if (!result.ok) return send(res, result.status, { ok: false, error: result.error }, retryAfterHeader(result));
      return send(res, 200, { ok: true, profile: result.value });
    }

    if (method === 'PUT') {
      if (!blobToken) return send(res, 500, { ok: false, error: 'Server is not set up' });
      // Only a verified account may put a picture on a public page, as with game thumbnails.
      if (!auth.user.verified) return send(res, 403, { ok: false, error: 'Verify your email first' });
      let bytes: Buffer;
      try {
        bytes = await readBody(req, MAX_LOOK_BYTES);
      } catch (err) {
        if (err instanceof PayloadTooLarge) return send(res, 413, { ok: false, error: 'Image must be 1 MB or less' });
        throw err;
      }
      const result = await uploadLook({
        store,
        user: auth.user,
        kind: kindFrom(req),
        bytes,
        contentType: req.headers['content-type'] ?? '',
        // The owner's id stays out of the public path. addRandomSuffix keeps each upload's address unique.
        putImage: async (pathname, data, contentType) =>
          (await put(pathname, data, { access: 'public', token: blobToken, addRandomSuffix: true, contentType })).url,
        deleteImage,
      });
      if (!result.ok) return send(res, result.status, { ok: false, error: result.error }, retryAfterHeader(result));
      return send(res, 200, { ok: true, profile: result.value });
    }

    // Read before the profile goes, so its uploaded pictures can be deleted afterwards.
    const looks = await store.getProfile(auth.user.id);
    const result = await deleteAccount({
      store,
      user: auth.user,
      // The hook URL is read here only. rebuildForClient keeps the config name and hook details out of the reply.
      rebuild: () => rebuildForClient({ trigger: hookRebuild(process.env.DEPLOY_HOOK_URL) }),
    });
    await removeUploads(looks ?? null, deleteImage);
    return send(res, 200, { ok: true, rebuild: result.rebuild });
  } catch (err) {
    console.error('profile: request failed', err);
    return send(res, 500, { ok: false, error: 'Something went wrong, try again' });
  }
}
