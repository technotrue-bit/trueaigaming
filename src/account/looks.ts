import { drawAvatar, drawBanner } from '../profile-look-view';
import {
  AVATAR_PRESETS, BANNER_PRESETS, MAX_LOOK_BYTES, UPLOAD_SIZE, avatarInitial, isUploadUrl, type LookKind, type Preset,
} from '../shared/profile-looks.mjs';
import { ApiError, apiFetch } from './api';

/**
 * The account page's Profile look section: a live preview, a grid of preset choices for the profile picture and the
 * banner, and an upload button for each. A preset saves as soon as it is picked. An upload is cropped and shrunk in the
 * browser first (which also drops photo metadata such as location), then sent to PUT /api/profile, which checks it
 * again and puts it on the profile.
 */

/** The profile fields this section reads. avatar and banner are missing until the database migration has run. */
export interface LookProfile {
  handle: string;
  display_name?: string | null;
  avatar?: string | null;
  banner?: string | null;
}

interface ProfileReply {
  ok: true;
  profile: LookProfile;
}

const FALLBACK = 'Something went wrong, try again.';
/** Pictures bigger than this are refused before decoding, so a huge file cannot freeze the page. */
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const LABELS: Record<LookKind, { none: string; yours: string }> = {
  avatar: { none: 'Your first letter', yours: 'Your uploaded picture' },
  banner: { none: 'Plain', yours: 'Your uploaded banner' },
};

const byId = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

const section = byId<HTMLElement>('looks');
const status = byId<HTMLElement>('looks-status');
const profileLink = byId<HTMLAnchorElement>('looks-profile-link');
const preview = { banner: byId<HTMLElement>('look-preview-banner'), avatar: byId<HTMLElement>('look-preview-avatar') };
const optionBoxes: Record<LookKind, HTMLElement | null> = { avatar: byId('avatar-options'), banner: byId('banner-options') };
const fileInputs: Record<LookKind, HTMLInputElement | null> = { avatar: byId('avatar-file'), banner: byId('banner-file') };

let current: LookProfile | null = null;
let busy = false;

function setStatus(text: string, isError = false): void {
  if (!status) return;
  status.textContent = text;
  status.classList.toggle('is-error', isError);
}

function setBusy(on: boolean): void {
  busy = on;
  section?.classList.toggle('is-busy', on);
  section?.setAttribute('aria-busy', String(on));
  for (const input of section?.querySelectorAll('input') ?? []) input.disabled = on;
}

/** One radio tile. `face` is what the tile shows. */
function option(kind: LookKind, value: string, label: string, face: Node, checked: boolean): HTMLLabelElement {
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = kind;
  input.value = value;
  input.checked = checked;
  input.setAttribute('aria-label', label);
  const tile = document.createElement('label');
  tile.className = 'look-option';
  tile.title = label;
  tile.append(input, face);
  return tile;
}

function imageFace(src: string): HTMLImageElement {
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  return img;
}

function swatch(className: string, text = ''): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `look-swatch ${className}`.trim();
  span.textContent = text;
  return span;
}

/** The tiles for one kind: nothing, the player's own upload when they have one, then the presets. */
function drawOptions(kind: LookKind, profile: LookProfile): void {
  const box = optionBoxes[kind];
  if (!box) return;
  const value = profile[kind] ?? '';
  const tiles: HTMLLabelElement[] = [];
  const none =
    kind === 'avatar'
      ? swatch('look-avatar-none', avatarInitial(profile.display_name, profile.handle))
      : swatch('look-banner', LABELS.banner.none);
  if (kind === 'avatar') none.style.background = 'linear-gradient(135deg, var(--pink), var(--cyan))';
  tiles.push(option(kind, '', LABELS[kind].none, none, value === ''));
  if (isUploadUrl(kind, value)) tiles.push(option(kind, value, LABELS[kind].yours, imageFace(value), true));
  const presets: readonly Preset[] = kind === 'avatar' ? AVATAR_PRESETS : BANNER_PRESETS;
  for (const preset of presets) {
    const stored = `preset:${preset.id}`;
    const face = preset.src ? imageFace(preset.src) : swatch(`look-gradient-${preset.gradient}`);
    tiles.push(option(kind, stored, preset.label, face, value === stored));
  }
  box.replaceChildren(...tiles);
}

function draw(profile: LookProfile): void {
  current = profile;
  if (preview.banner) drawBanner(preview.banner, profile.banner);
  if (preview.avatar) drawAvatar(preview.avatar, profile.avatar, profile.display_name, profile.handle);
  if (profileLink) profileLink.href = `/u/${encodeURIComponent(profile.handle)}`;
  drawOptions('avatar', profile);
  drawOptions('banner', profile);
}

/** Runs one save. The pickers are off while it runs, and a failure puts the last saved look back. */
async function save(task: () => Promise<ProfileReply>, done: string): Promise<void> {
  if (busy) return;
  setBusy(true);
  setStatus('Saving…');
  try {
    const reply = await task();
    draw(reply.profile);
    setStatus(done);
  } catch (err) {
    if (current) draw(current);
    setStatus(err instanceof ApiError ? err.message : FALLBACK, true);
  } finally {
    setBusy(false);
  }
}

function choose(kind: LookKind, value: string): void {
  void save(
    () => apiFetch<ProfileReply>('/api/profile', { method: 'POST', body: JSON.stringify({ [kind]: value || null }) }),
    'Saved.',
  );
}

/** Decodes a picture the browser can show, upright (photos carry their rotation in metadata). */
async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Some browsers cannot make a bitmap from every type they can show. Fall through to an <img>.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Crops the picture to fill the kind's shape (a square, or a 3:1 strip) around its middle, scales it to the upload
 * size and encodes it as WebP, or JPEG where the browser cannot write WebP. Drawing it fresh leaves out the original's
 * metadata. Throws an ApiError with a message for people when the picture cannot be read.
 */
async function shrink(file: File, kind: LookKind): Promise<Blob> {
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await decode(file);
  } catch (err) {
    throw new ApiError(0, "That picture couldn't be opened. Try a PNG, JPEG or WebP.", { cause: err });
  }
  const { width, height } = UPLOAD_SIZE[kind];
  const sourceWidth = source.width;
  const sourceHeight = source.height;
  if (!sourceWidth || !sourceHeight) throw new ApiError(0, "That picture couldn't be opened. Try a PNG, JPEG or WebP.");
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ApiError(0, FALLBACK);
  // A see-through picture gets the site's background colour behind it, which JPEG needs and WebP keeps the same.
  ctx.fillStyle = '#0b0221';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (sourceWidth - cropWidth) / 2, (sourceHeight - cropHeight) / 2, cropWidth, cropHeight, 0, 0, width, height);
  if ('close' in source) source.close();

  for (const quality of [0.86, 0.7, 0.5]) {
    let blob = await toBlob(canvas, 'image/webp', quality);
    // A browser that cannot write WebP gives PNG instead, which can be large. Use JPEG there.
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size <= MAX_LOOK_BYTES) return blob;
  }
  throw new ApiError(0, 'That picture is too detailed to shrink under 1 MB. Try another one.');
}

function upload(kind: LookKind, file: File): void {
  if (!file.type.startsWith('image/')) {
    setStatus('Pick a picture file, such as a PNG or JPEG.', true);
    return;
  }
  if (file.size > MAX_SOURCE_BYTES) {
    setStatus('That picture is over 20 MB. Pick a smaller one.', true);
    return;
  }
  void save(async () => {
    const body = await shrink(file, kind);
    return apiFetch<ProfileReply>(`/api/profile?kind=${kind}`, {
      method: 'PUT',
      body,
      headers: { 'Content-Type': body.type },
    });
  }, kind === 'avatar' ? 'Profile picture uploaded.' : 'Banner uploaded.');
}

/** Wires the section once. Safe when the page has no Profile look section. */
export function wireLooks(): void {
  for (const kind of ['avatar', 'banner'] as const) {
    optionBoxes[kind]?.addEventListener('change', (event) => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.type === 'radio' && input.checked) choose(kind, input.value);
    });
    const fileInput = fileInputs[kind];
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      // Cleared so picking the same file again still fires change.
      fileInput.value = '';
      if (file) upload(kind, file);
    });
  }
}

/** Shows the signed-in player's look. Called each time the account panel shows. */
export function showLooks(profile: LookProfile): void {
  setStatus('');
  draw(profile);
}
