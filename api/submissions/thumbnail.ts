import type { IncomingMessage, ServerResponse } from 'node:http';
import { put } from '@vercel/blob';
import { requireVerified } from '../../server/auth.mjs';
import { PayloadTooLarge, readBody, send } from '../../server/http.mjs';
import { retryAfterHeader, takeSlot } from '../../server/rate-limit.mjs';
import { createStore } from '../../server/store.mjs';
import { checkThumbnail, MAX_THUMBNAIL_BYTES } from '../../server/submissions.mjs';
import { serviceClient } from '../../server/supabase.mjs';

/* Thin wrapper. The file checks live in server/submissions.mjs. This file is the only place that reads the environment. */

const METHODS = ['POST'];
const CONTENT_TYPES: Record<'png' | 'jpg' | 'webp', string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? '';
  if (!METHODS.includes(method)) return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: METHODS.join(', ') });
  if (process.env.SUBMISSIONS_ENABLED !== 'true') return send(res, 503, { ok: false, error: 'Submissions are not open yet' });

  const url = process.env.SUPABASE_URL ?? '';
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  // Thumbnails need a public Blob store. The store behind BLOB_READ_WRITE_TOKEN is private (feedback), so this one is separate.
  const blobToken = process.env.THUMBNAIL_BLOB_READ_WRITE_TOKEN ?? '';
  // The service key is for the upload limit's count, which lives in the database.
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!url || !anonKey || !blobToken || !serviceKey) return send(res, 500, { ok: false, error: 'Server is not set up' });

  try {
    const auth = await requireVerified(req, { url, anonKey });
    if (!('user' in auth)) return send(res, auth.status, { ok: false, error: auth.error });

    let bytes: Buffer;
    try {
      bytes = await readBody(req, MAX_THUMBNAIL_BYTES);
    } catch (err) {
      if (err instanceof PayloadTooLarge) return send(res, 413, { ok: false, error: 'Image must be 1 MB or less' });
      throw err;
    }

    const checked = checkThumbnail(bytes, req.headers['content-type'] ?? '');
    if (!checked.ok) return send(res, checked.status, { ok: false, error: checked.error });

    // Counted only once the image passes, just before it is stored, so a wrong file does not use up the day's uploads.
    const slot = await takeSlot(createStore(serviceClient({ url, serviceKey })), auth.user.id, 'thumbnail');
    if (!slot.ok) return send(res, slot.status, { ok: false, error: slot.error }, retryAfterHeader(slot));

    // The owner's id stays out of the public path. addRandomSuffix keeps each upload's address unique.
    const blob = await put(`thumbnails/thumbnail.${checked.value.extension}`, bytes, {
      access: 'public',
      token: blobToken,
      addRandomSuffix: true,
      contentType: CONTENT_TYPES[checked.value.extension],
    });
    return send(res, 200, { ok: true, url: blob.url });
  } catch (err) {
    console.error('submissions: thumbnail upload failed', err);
    return send(res, 500, { ok: false, error: 'Something went wrong, try again' });
  }
}
