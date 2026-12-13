// @ts-check
// Profile looks: the profile picture (avatar) and banner a player shows on /u/<handle>. The API, the account page and the
// public profile page all import this module, so the list of presets and the rules match. Plain JavaScript, no
// dependencies.
//
// A stored look is one of:
//   null                      nothing chosen. The avatar shows the player's first letter, the banner a plain strip.
//   'preset:<id>'             one of the presets below. Preset art lives in public/looks/ (scripts/profile-art.mjs).
//   an upload address         https://<store>.public.blob.vercel-storage.com/avatars/... (or /banners/...). Only the API
//                             writes these, after it has checked the file, so the browser can never set one directly.
// The database check in supabase/migrations/0005_profile_looks.sql holds the column to the same shapes.

/** @typedef {'avatar' | 'banner'} LookKind */

/**
 * @typedef {object} Preset
 * @property {string} id
 * @property {string} label What a screen reader says, and the tooltip.
 * @property {string} [src] The picture, for presets that are art.
 * @property {string} [gradient] The CSS class suffix, for banners that are a colour wash instead of art.
 */

/**
 * @template T
 * @typedef {{ ok: true, value: T } | { ok: false, error: string }} Result
 */

/** @typedef {{ type: 'image', src: string } | { type: 'gradient', id: string }} LookSource */

/** Game characters and places, cropped from each game's own art. @type {readonly Preset[]} */
export const AVATAR_PRESETS = Object.freeze([
  { id: 'mammoth', label: 'Dozer Mammoth from Flag Pop', src: '/looks/avatars/mammoth.webp' },
  { id: 'axolotl', label: 'Heli Axolotl from Flag Pop', src: '/looks/avatars/axolotl.webp' },
  { id: 'turtle', label: 'Tank Turtle from Flag Pop', src: '/looks/avatars/turtle.webp' },
  { id: 'squishy', label: "Bao squishy from Aurora's World", src: '/looks/avatars/squishy.webp' },
  { id: 'party-island', label: 'The Super Star Party board', src: '/looks/avatars/party-island.webp' },
]);

/** Game scenes and colour washes. @type {readonly Preset[]} */
export const BANNER_PRESETS = Object.freeze([
  { id: 'flag-pop-island', label: 'Flag Pop island', src: '/looks/banners/flag-pop-island.webp' },
  { id: 'flag-pop-meadow', label: 'Flag Pop meadow', src: '/looks/banners/flag-pop-meadow.webp' },
  { id: 'aurora-beach', label: "Aurora's World beach", src: '/looks/banners/aurora-beach.webp' },
  { id: 'neon', label: 'Neon arcade', gradient: 'neon' },
  { id: 'sunset', label: 'Sunset', gradient: 'sunset' },
  { id: 'ocean', label: 'Deep ocean', gradient: 'ocean' },
]);

/** The largest upload the API takes. The account page shrinks pictures well below this before sending them. */
export const MAX_LOOK_BYTES = 1024 * 1024;

/** The size the account page crops and scales an upload to, before it sends it. */
export const UPLOAD_SIZE = Object.freeze({ avatar: { width: 512, height: 512 }, banner: { width: 1500, height: 500 } });

const PRESET_RE = /^preset:([a-z0-9-]{1,40})$/;
// One lowercase store label, the folder for the kind, then a file name. The API names uploads <kind>-<random>.<ext>.
const UPLOAD_RE = {
  avatar: /^https:\/\/([a-z0-9-]+\.public\.blob\.vercel-storage\.com)\/avatars\/[A-Za-z0-9._-]{1,120}$/,
  banner: /^https:\/\/([a-z0-9-]+\.public\.blob\.vercel-storage\.com)\/banners\/[A-Za-z0-9._-]{1,120}$/,
};

/** @param {LookKind} kind */
function presetsFor(kind) {
  return kind === 'avatar' ? AVATAR_PRESETS : BANNER_PRESETS;
}

/** @param {unknown} kind @returns {kind is LookKind} */
export function isLookKind(kind) {
  return kind === 'avatar' || kind === 'banner';
}

/**
 * The preset with this stored value, or null.
 * @param {LookKind} kind
 * @param {unknown} value
 * @returns {Preset | null}
 */
export function presetFor(kind, value) {
  if (typeof value !== 'string') return null;
  const match = PRESET_RE.exec(value);
  if (!match) return null;
  return presetsFor(kind).find((p) => p.id === match[1]) ?? null;
}

/**
 * True when `value` is the address of an uploaded picture of this kind. With `blobHost`, the project's own Blob host,
 * the address must be on that host too.
 * @param {LookKind} kind
 * @param {unknown} value
 * @param {{ blobHost?: string }} [options]
 */
export function isUploadUrl(kind, value, { blobHost } = {}) {
  if (typeof value !== 'string') return false;
  const match = UPLOAD_RE[kind].exec(value);
  if (!match) return false;
  return !blobHost || match[1] === blobHost.toLowerCase();
}

/**
 * Checks a look the player picked on the account page. Only "nothing" and the presets can be picked this way. An upload
 * is set by the upload route itself, so an address sent here is refused.
 * @param {LookKind} kind
 * @param {unknown} value
 * @returns {Result<string | null>}
 */
export function validateLookChoice(kind, value) {
  if (value === null || value === '') return { ok: true, value: null };
  if (presetFor(kind, value)) return { ok: true, value: /** @type {string} */ (value) };
  return { ok: false, error: kind === 'avatar' ? 'Pick one of the profile pictures shown' : 'Pick one of the banners shown' };
}

/**
 * What to draw for a stored look. Null for nothing, and for anything this build does not know (such as a preset that was
 * later removed), so the page falls back to the plain look instead of a broken picture.
 * @param {LookKind} kind
 * @param {unknown} value
 * @returns {LookSource | null}
 */
export function lookSource(kind, value) {
  const preset = presetFor(kind, value);
  if (preset?.src) return { type: 'image', src: preset.src };
  if (preset?.gradient) return { type: 'gradient', id: preset.gradient };
  if (isUploadUrl(kind, value)) return { type: 'image', src: /** @type {string} */ (value) };
  return null;
}

/**
 * The letter an avatar shows when there is no picture: the first letter of the display name, else of the handle.
 * @param {string | null | undefined} displayName
 * @param {string} handle
 */
export function avatarInitial(displayName, handle) {
  const source = (displayName ?? '').trim() || handle;
  const first = [...source][0] ?? '?';
  return first.toLocaleUpperCase();
}
