// @ts-check
// Profile looks logic: picking a preset profile picture or banner, uploading one's own, and removing uploaded pictures
// when they are replaced or the account goes. The store and the Blob calls are arguments, so tests pass in-memory fakes.
// Results are { ok: true, value } or { ok: false, status, error }, as in server/profiles.mjs.
import { isLookKind, isUploadUrl, validateLookChoice } from '../src/shared/profile-looks.mjs';
import { takeSlot } from './rate-limit.mjs';
import { checkThumbnail } from './submissions.mjs';

/**
 * @typedef {import('./store.mjs').Profile} Profile
 * @typedef {import('./store.mjs').Store} Store
 * @typedef {import('./auth.mjs').AuthUser} AuthUser
 * @typedef {import('../src/shared/profile-looks.mjs').LookKind} LookKind
 * @typedef {(pathname: string, bytes: Buffer, contentType: string) => Promise<string>} PutImage Stores a public file and returns its address.
 * @typedef {(url: string) => Promise<void>} DeleteImage
 */

/**
 * @template T
 * @typedef {import('./profiles.mjs').ProfileResult<T>} ProfileResult
 */

const CONTENT_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** @returns {{ ok: false, status: 409, error: string }} */
function chooseAHandle() {
  return { ok: false, status: 409, error: 'Choose a handle' };
}

/**
 * Deletes an uploaded picture that is no longer in use. Only addresses of the given kind are touched, so a preset or
 * anything unexpected is left alone. A failure is logged and never fails the request: the profile has already changed.
 * @param {LookKind} kind
 * @param {unknown} url
 * @param {DeleteImage | undefined} deleteImage
 * @param {(message: string) => void} log
 */
async function dropUpload(kind, url, deleteImage, log) {
  if (!deleteImage || !isUploadUrl(kind, url)) return;
  try {
    await deleteImage(/** @type {string} */ (url));
  } catch {
    log(`profile-looks: could not delete an old ${kind} picture`);
  }
}

/**
 * Sets the signed-in user's profile picture and/or banner to a preset, or clears it. `input` is the request body: only
 * its avatar and banner keys are read, and a key that is missing leaves that look as it is. An uploaded picture that
 * this replaces is deleted.
 * @param {{ store: Store, user: AuthUser, input: unknown, deleteImage?: DeleteImage, log?: (message: string) => void }} args
 * @returns {Promise<ProfileResult<Profile>>}
 */
export async function setLooks({ store, user, input, deleteImage, log = (message) => console.error(message) }) {
  const body = typeof input === 'object' && input !== null ? /** @type {Record<string, unknown>} */ (input) : {};
  /** @type {{ avatar?: string | null, banner?: string | null }} */
  const patch = {};
  for (const kind of /** @type {const} */ (['avatar', 'banner'])) {
    if (!(kind in body)) continue;
    const checked = validateLookChoice(kind, body[kind]);
    if (!checked.ok) return { ok: false, status: 400, error: checked.error };
    patch[kind] = checked.value;
  }
  if (Object.keys(patch).length === 0) return { ok: false, status: 400, error: 'Nothing to change' };

  const existing = await store.getProfile(user.id);
  if (!existing) return chooseAHandle();
  const value = await store.updateProfile(user.id, patch);
  if (patch.avatar !== undefined && existing.avatar !== patch.avatar) await dropUpload('avatar', existing.avatar, deleteImage, log);
  if (patch.banner !== undefined && existing.banner !== patch.banner) await dropUpload('banner', existing.banner, deleteImage, log);
  return { ok: true, value };
}

/**
 * Stores a picture the signed-in user uploaded as their profile picture or banner, and puts it on their profile. The
 * file is checked by its bytes (PNG, JPEG or WebP, 1 MB or less; SVG and the rest are refused) before anything is
 * stored, and each stored upload uses one of the account's image uploads for the day, shared with game thumbnails. The
 * picture it replaces, if that was an upload, is deleted. If the profile cannot be updated, the new file is deleted again.
 * @param {{
 *   store: Store, user: AuthUser, kind: unknown, bytes: Buffer, contentType: string,
 *   putImage: PutImage, deleteImage?: DeleteImage, log?: (message: string) => void,
 * }} args
 * @returns {Promise<ProfileResult<Profile>>}
 */
export async function uploadLook({ store, user, kind, bytes, contentType, putImage, deleteImage, log = (message) => console.error(message) }) {
  if (!isLookKind(kind)) return { ok: false, status: 400, error: 'Choose a profile picture or a banner' };
  const checked = checkThumbnail(bytes, contentType);
  if (!checked.ok) return { ok: false, status: checked.status, error: checked.error };

  const existing = await store.getProfile(user.id);
  if (!existing) return chooseAHandle();

  // Counted only once the file passes, so a wrong file does not use up the day's uploads.
  const slot = await takeSlot(store, user.id, 'thumbnail');
  if (!slot.ok) return slot;

  const extension = checked.value.extension;
  const url = await putImage(`${kind}s/${kind}.${extension}`, bytes, CONTENT_TYPES[extension]);
  /** @type {Profile} */
  let value;
  try {
    // The database check refuses any other address, so this fails early with a clear log line instead.
    if (!isUploadUrl(kind, url)) throw new Error(`profile-looks: the Blob store returned an unexpected ${kind} address`);
    value = await store.updateProfile(user.id, { [kind]: url });
  } catch (err) {
    await dropUpload(kind, url, deleteImage, log);
    throw err;
  }
  if (existing[kind] !== url) await dropUpload(kind, existing[kind], deleteImage, log);
  return { ok: true, value };
}

/**
 * Deletes a profile's uploaded pictures, for when the account is deleted. Presets and empty looks are skipped. Never
 * throws.
 * @param {Pick<Profile, 'avatar' | 'banner'> | null} profile
 * @param {DeleteImage | undefined} deleteImage
 * @param {(message: string) => void} [log]
 */
export async function removeUploads(profile, deleteImage, log = (message) => console.error(message)) {
  if (!profile) return;
  await dropUpload('avatar', profile.avatar, deleteImage, log);
  await dropUpload('banner', profile.banner, deleteImage, log);
}
