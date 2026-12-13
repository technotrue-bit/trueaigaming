// Shared profile look rules (src/shared/profile-looks.mjs), and the preset art each one points to. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  AVATAR_PRESETS, BANNER_PRESETS, avatarInitial, isUploadUrl, lookSource, presetFor, validateLookChoice,
} from '../src/shared/profile-looks.mjs';

const HOST = 'abc123.public.blob.vercel-storage.com';

test('every preset with art has its file in public/, and ids are unique', () => {
  for (const list of [AVATAR_PRESETS, BANNER_PRESETS]) {
    const ids = list.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const p of list) {
      assert.match(p.id, /^[a-z0-9-]{1,40}$/);
      assert.ok(p.src || p.gradient, p.id);
      if (p.src) assert.ok(existsSync(`public${p.src}`), `missing public${p.src}`);
    }
  }
});

test('every gradient banner has its CSS class', () => {
  const css = readFileSync('src/style.css', 'utf8');
  for (const p of BANNER_PRESETS.filter((b) => b.gradient)) assert.ok(css.includes(`.look-gradient-${p.gradient}`), p.id);
});

test('presetFor finds presets of the right kind only', () => {
  assert.equal(presetFor('avatar', 'preset:mammoth')?.id, 'mammoth');
  assert.equal(presetFor('banner', 'preset:mammoth'), null);
  assert.equal(presetFor('avatar', 'mammoth'), null);
  assert.equal(presetFor('avatar', 'preset:MAMMOTH'), null);
  assert.equal(presetFor('avatar', null), null);
});

test('validateLookChoice takes presets and nothing, and refuses everything else', () => {
  assert.deepEqual(validateLookChoice('avatar', 'preset:turtle'), { ok: true, value: 'preset:turtle' });
  assert.deepEqual(validateLookChoice('banner', null), { ok: true, value: null });
  assert.deepEqual(validateLookChoice('banner', ''), { ok: true, value: null });
  for (const v of [`https://${HOST}/avatars/a.webp`, 'preset:none', 'data:image/png;base64,AAA', undefined, 1]) {
    assert.equal(validateLookChoice('avatar', v).ok, false, String(v));
  }
});

test('isUploadUrl takes only the Blob store folder for the kind, and the project host when given', () => {
  assert.equal(isUploadUrl('avatar', `https://${HOST}/avatars/avatar-x.webp`), true);
  assert.equal(isUploadUrl('banner', `https://${HOST}/banners/banner-x.png`), true);
  assert.equal(isUploadUrl('avatar', `https://${HOST}/banners/banner-x.png`), false);
  assert.equal(isUploadUrl('avatar', `https://${HOST}/thumbnails/t.png`), false);
  assert.equal(isUploadUrl('avatar', `http://${HOST}/avatars/a.webp`), false);
  assert.equal(isUploadUrl('avatar', `https://${HOST}/avatars/a/b.webp`), false);
  assert.equal(isUploadUrl('avatar', `https://${HOST}.evil.example/avatars/a.webp`), false);
  assert.equal(isUploadUrl('avatar', `https://evil.example/?x=${HOST}/avatars/a.webp`), false);
  assert.equal(isUploadUrl('avatar', `https://${HOST}/avatars/a.webp`, { blobHost: HOST }), true);
  assert.equal(isUploadUrl('avatar', `https://${HOST}/avatars/a.webp`, { blobHost: 'other.public.blob.vercel-storage.com' }), false);
});

test('lookSource gives the picture, the gradient, or null for anything unknown', () => {
  assert.deepEqual(lookSource('avatar', 'preset:squishy'), { type: 'image', src: '/looks/avatars/squishy.webp' });
  assert.deepEqual(lookSource('banner', 'preset:neon'), { type: 'gradient', id: 'neon' });
  assert.deepEqual(lookSource('banner', `https://${HOST}/banners/b.webp`), { type: 'image', src: `https://${HOST}/banners/b.webp` });
  assert.equal(lookSource('avatar', 'preset:gone'), null);
  assert.equal(lookSource('avatar', 'https://evil.example/a.png'), null);
  assert.equal(lookSource('avatar', null), null);
});

test('avatarInitial uses the display name, then the handle, and keeps an emoji whole', () => {
  assert.equal(avatarInitial('ada lovelace', 'ada'), 'A');
  assert.equal(avatarInitial('  ', 'zed'), 'Z');
  assert.equal(avatarInitial(null, 'kit'), 'K');
  assert.equal(avatarInitial('🦊 Fox', 'fox'), '🦊');
});
