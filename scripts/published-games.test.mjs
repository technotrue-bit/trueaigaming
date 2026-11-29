// Published games: approved submission rows become Game entries for the build. Nothing here makes a network call.
// Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fetchRowsWithRetry, formatSubmissionError, isTransientFetchError, loadPublishedGames, submissionToGame } from './published-games.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/published-games.json', import.meta.url));
const PLACEHOLDER = '/thumbs/placeholder.png';
const PLACEHOLDER_FILE = fileURLToPath(new URL('../public/thumbs/placeholder.png', import.meta.url));

/** A row as Supabase returns it: snake_case columns plus the owner's profile. */
const row = {
  slug: 'pie-flick',
  name: 'Pie Flick',
  description: 'Flick pies into the oven.',
  how_it_was_made: 'Made with an AI assistant.',
  play_url: 'https://play.example.com/pie',
  source_url: 'https://github.com/example/pie',
  thumbnail_url: 'https://abc.public.blob.vercel-storage.com/pie.png',
  min_players: 1,
  max_players: 4,
  profiles: { handle: 'pie-dev', display_name: 'Pie Dev' },
};
const withFields = (/** @type {Record<string, unknown>} */ changes) => ({ ...row, ...changes });

const enabled = {
  SUBMISSIONS_ENABLED: 'true',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key-test',
};

/** A fetchRows fake that returns the rows as a complete Supabase reply and records each call's config. */
function fakeFetch(/** @type {unknown[]} */ rows) {
  /** @type {unknown[]} */
  const calls = [];
  const fetchRows = async (/** @type {unknown} */ config) => {
    calls.push(config);
    return { data: rows, error: null, count: rows.length };
  };
  return { fetchRows, calls };
}

/** A fetchRows fake that fails the test if the loader calls it. */
const neverFetch = async () => {
  throw new Error('fetchRows must not run');
};

// ---------- Loader ----------

test('disabled flag returns no games and reads nothing', async () => {
  // The file path does not exist, so any read would throw.
  const env = { SUBMISSIONS_ENABLED: 'false', PUBLISHED_GAMES_JSON: '/no/such/published-games.json' };
  assert.deepEqual(await loadPublishedGames({ env, fetchRows: neverFetch, existingIds: [] }), []);
  assert.deepEqual(await loadPublishedGames({ env: {}, fetchRows: neverFetch, existingIds: [] }), []);
});

test('enabled: a valid row maps to a Game with external true', async () => {
  const { fetchRows } = fakeFetch([row]);
  const games = await loadPublishedGames({ env: enabled, fetchRows, existingIds: ['super-star-party'] });
  assert.deepEqual(games, [
    {
      id: 'pie-flick',
      name: 'Pie Flick',
      description: 'Flick pies into the oven.',
      playUrl: 'https://play.example.com/pie',
      thumbnail: 'https://abc.public.blob.vercel-storage.com/pie.png',
      thumbSize: { width: 1280, height: 720 },
      status: 'live',
      repo: 'https://github.com/example/pie',
      howItWasMade: 'Made with an AI assistant.',
      minPlayers: 1,
      maxPlayers: 4,
      author: 'Pie Dev',
      external: true,
    },
  ]);
});

test('a missing thumbnail uses the placeholder, and the placeholder is 1280x720', async () => {
  // PNG width and height are the big-endian 32-bit fields at bytes 16 to 23 of the IHDR chunk.
  const png = readFileSync(PLACEHOLDER_FILE);
  assert.equal(png.readUInt32BE(16), 1280);
  assert.equal(png.readUInt32BE(20), 720);
  for (const thumbnail_url of [null, undefined, '', '   ']) {
    const { fetchRows } = fakeFetch([withFields({ thumbnail_url })]);
    const [game] = await loadPublishedGames({ env: enabled, fetchRows, existingIds: [] });
    assert.equal(game.thumbnail, PLACEHOLDER, String(thumbnail_url));
  }
  assert.equal(existsSync(PLACEHOLDER_FILE), true);
});

test('a slug that matches a games.json id throws', async () => {
  const { fetchRows } = fakeFetch([withFields({ slug: 'super-star-party' })]);
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows, existingIds: ['super-star-party'] }),
    { message: 'Submission slug "super-star-party" collides with a games.json id' },
  );
});

test('a row failing validation throws instead of being dropped', async () => {
  const { fetchRows } = fakeFetch([row, withFields({ slug: 'bad-one', play_url: 'http://play.example.com/x' })]);
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows, existingIds: [] }),
    /Published submission "bad-one" is invalid: Play link must use https/,
  );
});

test('every invalid row shape throws from submissionToGame', () => {
  const invalid = [
    { name: '' },
    { slug: 'Bad Slug' },
    { description: 'x'.repeat(141) },
    { how_it_was_made: '' },
    { play_url: 'http://play.example.com/x' },
    { thumbnail_url: 'https://example.com/pie.png' },
    { min_players: 3, max_players: 2 },
    { min_players: '1', max_players: '4' },
  ];
  for (const changes of invalid) {
    assert.throws(() => submissionToGame(withFields(changes)), /is invalid: /, JSON.stringify(changes));
  }
  assert.throws(() => submissionToGame(null), /is invalid: /);
});

test('enabled without Supabase env throws the documented message', async () => {
  const message = 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when SUBMISSIONS_ENABLED=true';
  const missing = [
    { SUBMISSIONS_ENABLED: 'true' },
    { SUBMISSIONS_ENABLED: 'true', SUPABASE_URL: 'https://project.supabase.co' },
    { SUBMISSIONS_ENABLED: 'true', SUPABASE_SERVICE_ROLE_KEY: 'service-key-test' },
  ];
  for (const env of missing) {
    await assert.rejects(loadPublishedGames({ env, fetchRows: neverFetch, existingIds: [] }), { message });
  }
});

test('PUBLISHED_GAMES_JSON reads the fixture rows instead of Supabase', async () => {
  const env = { SUBMISSIONS_ENABLED: 'true', PUBLISHED_GAMES_JSON: FIXTURE };
  const games = await loadPublishedGames({ env, fetchRows: neverFetch, existingIds: [] });
  assert.deepEqual(games.map((g) => g.id), ['fixture-game']);
  assert.equal(games[0].external, true);
  assert.equal(games[0].thumbnail, PLACEHOLDER);
});

test('PUBLISHED_GAMES_JSON is ignored in production: the loader throws instead of reading a fixture', async () => {
  const env = { SUBMISSIONS_ENABLED: 'true', PUBLISHED_GAMES_JSON: FIXTURE, VERCEL_ENV: 'production' };
  await assert.rejects(
    loadPublishedGames({ env, fetchRows: neverFetch, existingIds: [] }),
    { message: 'PUBLISHED_GAMES_JSON must not be set in production' },
  );
  // Other environments, and a disabled flag, are not affected.
  const preview = { ...env, VERCEL_ENV: 'preview' };
  assert.equal((await loadPublishedGames({ env: preview, fetchRows: neverFetch, existingIds: [] })).length, 1);
  assert.deepEqual(await loadPublishedGames({ env: { ...env, SUBMISSIONS_ENABLED: 'false' }, fetchRows: neverFetch, existingIds: [] }), []);
});

test('BLOB_PUBLIC_HOST: an approved row with a thumbnail from another host throws', async () => {
  const host = 'abc123.public.blob.vercel-storage.com';
  const env = { ...enabled, BLOB_PUBLIC_HOST: host };
  const own = withFields({ thumbnail_url: `https://${host}/pie.png` });
  const games = await loadPublishedGames({ env, fetchRows: fakeFetch([own]).fetchRows, existingIds: [] });
  assert.equal(games[0].thumbnail, `https://${host}/pie.png`);

  // The row fixture's own thumbnail is on abc.public.blob..., not the configured store.
  await assert.rejects(
    loadPublishedGames({ env, fetchRows: fakeFetch([row]).fetchRows, existingIds: [] }),
    { message: /Published submission "pie-flick" is invalid: Thumbnail must be hosted on Vercel Blob/ },
  );
  // Without the variable the generic rule applies.
  assert.equal((await loadPublishedGames({ env: enabled, fetchRows: fakeFetch([row]).fetchRows, existingIds: [] })).length, 1);
});

test('Supabase URL and service key come from the env argument and go to fetchRows', async () => {
  const { fetchRows, calls } = fakeFetch([]);
  assert.deepEqual(await loadPublishedGames({ env: enabled, fetchRows, existingIds: [] }), []);
  assert.deepEqual(calls, [{ url: 'https://project.supabase.co', serviceKey: 'service-key-test' }]);
});

test('two rows with the same slug throw', async () => {
  const { fetchRows } = fakeFetch([row, withFields({ name: 'Pie Flick Two' })]);
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows, existingIds: [] }),
    { message: 'Submission slug "pie-flick" appears more than once' },
  );
});

test('rows that are not an array throw', async () => {
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows: async () => ({ rows: [] }), existingIds: [] }),
    { message: 'Published submissions must be an array of rows' },
  );
});

test('a Supabase reply with a null body throws instead of becoming an empty list', async () => {
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows: async () => ({ data: null, error: null, count: null }), existingIds: [] }),
    { message: 'Could not load approved submissions: the reply had no data' },
  );
});

test('a reply with fewer rows than its count throws, so a server row cap cannot drop games', async () => {
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows: async () => ({ data: [row], error: null, count: 2 }), existingIds: [] }),
    { message: 'Could not load approved submissions: got 1 of 2 rows' },
  );
});

test('a reply with an error throws with the error message only', async () => {
  await assert.rejects(
    loadPublishedGames({
      env: enabled,
      fetchRows: async () => ({ data: null, error: { message: 'permission denied' }, count: null }),
      existingIds: [],
    }),
    { message: 'Could not load approved submissions: permission denied' },
  );
});

test('a fetch error includes its cause in the thrown message', async () => {
  const error = { message: 'TypeError: fetch failed', cause: { message: 'getaddrinfo ENOTFOUND project.supabase.co', code: 'ENOTFOUND' } };
  await assert.rejects(
    loadPublishedGames({
      env: enabled,
      fetchRows: async () => ({ data: null, error, count: null }),
      existingIds: [],
      retryWait: async () => {},
    }),
    { message: 'Could not load approved submissions: TypeError: fetch failed: getaddrinfo ENOTFOUND project.supabase.co: ENOTFOUND' },
  );
});

test('a brief fetch failure is retried, then the rows are used', async () => {
  let calls = 0;
  const fetchRows = async () => {
    calls += 1;
    if (calls < 3) return { data: null, error: { message: 'TypeError: fetch failed' }, count: null };
    return { data: [row], error: null, count: 1 };
  };
  const games = await loadPublishedGames({ env: enabled, fetchRows, existingIds: [], retryWait: async () => {} });
  assert.equal(calls, 3);
  assert.equal(games[0].id, 'pie-flick');
});

test('a permission error is not retried', async () => {
  let calls = 0;
  const fetchRows = async () => {
    calls += 1;
    return { data: null, error: { message: 'permission denied' }, count: null };
  };
  await assert.rejects(
    loadPublishedGames({ env: enabled, fetchRows, existingIds: [], retryWait: async () => {} }),
    { message: 'Could not load approved submissions: permission denied' },
  );
  assert.equal(calls, 1);
});

test('formatSubmissionError and isTransientFetchError cover a bare TypeError', () => {
  assert.equal(formatSubmissionError({ message: 'permission denied' }), 'permission denied');
  assert.equal(isTransientFetchError({ message: 'TypeError: fetch failed' }), true);
  assert.equal(isTransientFetchError({ message: 'permission denied' }), false);
  assert.equal(isTransientFetchError(new TypeError('fetch failed')), true);
});

test('fetchRowsWithRetry rethrows a non-transient thrown error on the first attempt', async () => {
  let calls = 0;
  await assert.rejects(
    fetchRowsWithRetry(
      async () => {
        calls += 1;
        throw new Error('boom');
      },
      { wait: async () => {} },
    ),
    { message: 'boom' },
  );
  assert.equal(calls, 1);
});

// ---------- Row mapping ----------

test('author is the display name, or the handle when the name is blank', () => {
  assert.equal(submissionToGame(row).author, 'Pie Dev');
  assert.equal(submissionToGame(withFields({ profiles: { handle: 'pie-dev', display_name: null } })).author, 'pie-dev');
  assert.equal(submissionToGame(withFields({ profiles: { handle: 'pie-dev', display_name: '   ' } })).author, 'pie-dev');
});

test('a blank handle with no display name has no author and throws', () => {
  assert.throws(
    () => submissionToGame(withFields({ profiles: { handle: '   ', display_name: null } })),
    { message: 'Published submission "pie-flick" has no author' },
  );
});

test('a row without a profile throws', () => {
  assert.throws(() => submissionToGame(withFields({ profiles: null })), /Published submission "pie-flick" has no author/);
});

test('a blank source link gives no repo', () => {
  assert.equal(submissionToGame(withFields({ source_url: null })).repo, undefined);
  assert.equal(submissionToGame(withFields({ source_url: '  ' })).repo, undefined);
});

test('the fixture row is valid and has slug fixture-game', () => {
  const rows = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  assert.equal(rows.length, 1);
  assert.equal(submissionToGame(rows[0]).id, 'fixture-game');
});
