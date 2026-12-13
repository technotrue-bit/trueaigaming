// Profile looks: presets, uploads and clean-up. In-memory store and fake Blob calls only. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from './test-store.mjs';
import { removeUploads, setLooks, uploadLook } from './profile-looks.mjs';
import { LIMITS } from './rate-limit.mjs';

const HOST = 'https://abc123.public.blob.vercel-storage.com';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(64)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function user(id = 'user-1') {
  return { id, email: `${id}@example.com`, verified: true, handle: 'ada', displayName: 'Ada', ageConfirmed: true };
}

function storeWith(profile = {}) {
  return createTestStore({ profiles: [{ id: 'user-1', handle: 'ada', display_name: 'Ada', ...profile }] });
}

/** Fake Blob calls: put records the file and returns an address in the folder the path names. */
function blob() {
  const puts = [];
  const deletes = [];
  let n = 0;
  return {
    puts,
    deletes,
    putImage: async (pathname, bytes, contentType) => {
      puts.push({ pathname, bytes, contentType });
      const [folder, name] = pathname.split('/');
      const [base, ext] = name.split('.');
      n += 1;
      return `${HOST}/${folder}/${base}-r${n}.${ext}`;
    },
    deleteImage: async (url) => {
      deletes.push(url);
    },
  };
}

const quiet = () => {};

test('setLooks sets a preset avatar and banner', async () => {
  const store = storeWith();
  const result = await setLooks({ store, user: user(), input: { avatar: 'preset:mammoth', banner: 'preset:neon' } });
  assert.equal(result.ok, true);
  assert.equal(result.value.avatar, 'preset:mammoth');
  assert.equal(result.value.banner, 'preset:neon');
});

test('setLooks changes only the keys it is given', async () => {
  const store = storeWith({ avatar: 'preset:turtle', banner: 'preset:sunset' });
  const result = await setLooks({ store, user: user(), input: { banner: 'preset:ocean' } });
  assert.equal(result.value.avatar, 'preset:turtle');
  assert.equal(result.value.banner, 'preset:ocean');
});

test('setLooks clears a look with null or an empty string', async () => {
  const store = storeWith({ avatar: 'preset:turtle', banner: 'preset:sunset' });
  const result = await setLooks({ store, user: user(), input: { avatar: null, banner: '' } });
  assert.equal(result.value.avatar, null);
  assert.equal(result.value.banner, null);
});

test('setLooks refuses addresses, unknown presets and the wrong kind of preset, and changes nothing', async () => {
  const bad = [
    { avatar: `${HOST}/avatars/avatar-x.webp` },
    { avatar: 'https://evil.example/a.png' },
    { avatar: 'javascript:alert(1)' },
    { avatar: 'preset:nope' },
    { avatar: 'preset:neon' },
    { banner: 'preset:mammoth' },
    { banner: 42 },
    { avatar: { src: 'x' } },
  ];
  for (const input of bad) {
    const store = storeWith({ avatar: 'preset:turtle' });
    const result = await setLooks({ store, user: user(), input });
    assert.equal(result.ok, false, JSON.stringify(input));
    assert.equal(result.status, 400);
    assert.equal(store.state.profiles.get('user-1').avatar, 'preset:turtle');
  }
});

test('setLooks with nothing to change is a 400', async () => {
  const result = await setLooks({ store: storeWith(), user: user(), input: { other: 1 } });
  assert.deepEqual(result, { ok: false, status: 400, error: 'Nothing to change' });
});

test('setLooks before the player has a profile asks for a handle', async () => {
  const result = await setLooks({ store: createTestStore(), user: user(), input: { avatar: 'preset:mammoth' } });
  assert.deepEqual(result, { ok: false, status: 409, error: 'Choose a handle' });
});

test('setLooks deletes the uploaded picture it replaces, and leaves presets alone', async () => {
  const old = `${HOST}/avatars/avatar-old.webp`;
  const store = storeWith({ avatar: old, banner: 'preset:neon' });
  const b = blob();
  await setLooks({ store, user: user(), input: { avatar: 'preset:mammoth', banner: 'preset:sunset' }, deleteImage: b.deleteImage });
  assert.deepEqual(b.deletes, [old]);
});

test('setLooks still succeeds when deleting the old picture fails', async () => {
  const store = storeWith({ avatar: `${HOST}/avatars/avatar-old.webp` });
  const logs = [];
  const result = await setLooks({
    store,
    user: user(),
    input: { avatar: null },
    deleteImage: async () => { throw new Error('blob down'); },
    log: (m) => logs.push(m),
  });
  assert.equal(result.ok, true);
  assert.equal(logs.length, 1);
});

test('uploadLook stores a checked avatar under avatars/ and puts it on the profile', async () => {
  const store = storeWith();
  const b = blob();
  const result = await uploadLook({ store, user: user(), kind: 'avatar', bytes: WEBP, contentType: 'image/webp', ...b });
  assert.equal(result.ok, true);
  assert.equal(b.puts.length, 1);
  assert.equal(b.puts[0].pathname, 'avatars/avatar.webp');
  assert.equal(b.puts[0].contentType, 'image/webp');
  assert.equal(result.value.avatar, `${HOST}/avatars/avatar-r1.webp`);
  assert.equal(store.state.profiles.get('user-1').avatar, result.value.avatar);
});

test('uploadLook stores a banner under banners/, and the stored type comes from the bytes', async () => {
  const store = storeWith();
  const b = blob();
  const result = await uploadLook({ store, user: user(), kind: 'banner', bytes: PNG, contentType: 'image/png; charset=binary', ...b });
  assert.equal(result.value.banner, `${HOST}/banners/banner-r1.png`);
  assert.equal(b.puts[0].contentType, 'image/png');
});

test('uploadLook refuses SVG, a type that does not match the bytes, and too large a file, storing nothing', async () => {
  const cases = [
    [SVG, 'image/svg+xml', 415],
    [PNG, 'image/webp', 415],
    [WEBP, 'text/html', 415],
    [Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]), 'image/png', 413],
  ];
  for (const [bytes, contentType, status] of cases) {
    const store = storeWith();
    const b = blob();
    const result = await uploadLook({ store, user: user(), kind: 'avatar', bytes, contentType, ...b });
    assert.equal(result.ok, false, contentType);
    assert.equal(result.status, status);
    assert.equal(b.puts.length, 0);
    assert.equal(store.state.rateHits.size, 0, 'a refused file does not use an upload');
  }
});

test('uploadLook refuses an unknown kind', async () => {
  const b = blob();
  const result = await uploadLook({ store: storeWith(), user: user(), kind: 'thumbnails', bytes: PNG, contentType: 'image/png', ...b });
  assert.equal(result.status, 400);
  assert.equal(b.puts.length, 0);
});

test('uploadLook before the player has a profile asks for a handle and stores nothing', async () => {
  const b = blob();
  const result = await uploadLook({ store: createTestStore(), user: user(), kind: 'avatar', bytes: PNG, contentType: 'image/png', ...b });
  assert.deepEqual(result, { ok: false, status: 409, error: 'Choose a handle' });
  assert.equal(b.puts.length, 0);
});

test('uploadLook shares the daily image upload limit with game thumbnails', async () => {
  const store = storeWith();
  const b = blob();
  for (let i = 0; i < LIMITS.thumbnail.max; i++) {
    const ok = await uploadLook({ store, user: user(), kind: 'avatar', bytes: PNG, contentType: 'image/png', ...b, log: quiet });
    assert.equal(ok.ok, true);
  }
  const refused = await uploadLook({ store, user: user(), kind: 'banner', bytes: PNG, contentType: 'image/png', ...b });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 429);
  assert.ok(refused.retryAfter > 0);
  assert.equal(b.puts.length, LIMITS.thumbnail.max);
});

test('uploadLook deletes the uploaded picture it replaces', async () => {
  const old = `${HOST}/avatars/avatar-old.webp`;
  const store = storeWith({ avatar: old });
  const b = blob();
  await uploadLook({ store, user: user(), kind: 'avatar', bytes: PNG, contentType: 'image/png', ...b });
  assert.deepEqual(b.deletes, [old]);
});

test('uploadLook deletes the new file again when the profile update fails', async () => {
  const store = storeWith();
  store.updateProfile = async () => { throw Object.assign(new Error('check violation'), { code: '23514' }); };
  const b = blob();
  await assert.rejects(uploadLook({ store, user: user(), kind: 'avatar', bytes: PNG, contentType: 'image/png', ...b }), /check violation/);
  assert.deepEqual(b.deletes, [`${HOST}/avatars/avatar-r1.png`]);
});

test('uploadLook refuses an address from the Blob store that is not in the right folder', async () => {
  const store = storeWith();
  const b = blob();
  const putImage = async () => 'https://evil.example/x.png';
  await assert.rejects(uploadLook({ store, user: user(), kind: 'avatar', bytes: PNG, contentType: 'image/png', putImage, deleteImage: b.deleteImage }));
  assert.equal(store.state.profiles.get('user-1').avatar, null);
  assert.deepEqual(b.deletes, [], 'an address outside the store is never passed to delete');
});

test('removeUploads deletes uploaded pictures only, and never throws', async () => {
  const b = blob();
  await removeUploads({ avatar: `${HOST}/avatars/a.webp`, banner: 'preset:neon' }, b.deleteImage);
  assert.deepEqual(b.deletes, [`${HOST}/avatars/a.webp`]);
  await removeUploads(null, b.deleteImage);
  await removeUploads({ avatar: `${HOST}/avatars/a.webp`, banner: `${HOST}/banners/b.webp` }, async () => { throw new Error('x'); }, quiet);
});
