// The site keeps working when things go wrong: a flaky games.json, no JavaScript, and addresses people type by hand.
// Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const entry = { id: 'demo', name: 'Demo', description: 'A demo game', playUrl: 'https://demo.example/', thumbnail: '/thumbs/demo.png', status: 'live' };

/** A fresh copy of src/games.ts with no bundler, so each test starts with no request in flight. */
let copies = 0;
async function importBrowserGames() {
  const shared = pathToFileURL(join(ROOT, 'src/shared/submission-rules.mjs')).href;
  const source = read('src/games.ts').replace("import './style.css';", '').replace("'./shared/submission-rules.mjs'", JSON.stringify(shared));
  const js = `${stripTypeScriptTypes(source)}\n// copy ${++copies}`;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}

const ok = async () => ({ ok: true, status: 200, json: async () => [entry] });

test('games.json: a dropped connection is retried, and the list still loads', async (t) => {
  const { loadGames } = await importBrowserGames();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) throw new TypeError('Failed to fetch');
    return ok();
  });
  const games = await loadGames();
  assert.equal(calls, 2);
  assert.equal(games[0].id, 'demo');
});

test('games.json: a server error is retried; a 404 is not', async (t) => {
  const { loadGames } = await importBrowserGames();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => (++calls < 3 ? { ok: false, status: 503 } : ok()));
  assert.equal((await loadGames()).length, 1);
  assert.equal(calls, 3);

  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => (++calls, { ok: false, status: 404 }));
  await assert.rejects(loadGames(), /HTTP 404/);
  assert.equal(calls, 1);
});

test('games.json: callers at the same moment share one request, and a later call asks again', async (t) => {
  const { loadGames } = await importBrowserGames();
  const fetch = t.mock.method(globalThis, 'fetch', ok);
  const [a, b] = await Promise.all([loadGames(), loadGames()]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(a, b);
  await loadGames();
  assert.equal(fetch.mock.callCount(), 2);
});

test('home: a failed refresh keeps the prerendered cards', () => {
  const home = read('src/home.ts');
  assert.match(home, /onError\(err\) \{\s*\/\/[^\n]*\n\s*if \(grid\.querySelector\('li\.card\[data-game\]'\)\)/);
});

test('play page: the built-in map carries what play.ts needs to run a game without games.json', () => {
  assert.match(read('play.html'), /window\.__tagGameMap = map;/);
  const config = read('vite.config.ts');
  for (const key of ['u', 'n', 'd', 'm', 'c', 's', 'v', 'o', 'w', 'h', 'lw', 'lh']) assert.ok(config.includes(`'${key}'`) || config.includes(`${key}:`), key);
  const play = read('src/play.ts');
  assert.match(play, /function bakedGame\(/);
  assert.match(play, /if \(currentGame \|\| frameWrap\.querySelector\('iframe\.game-frame'\)\) return;/);
});

test('game page: Forward back into the play address opens the game again', () => {
  const page = read('src/game-page.ts');
  assert.match(page, /tagPlay !== true\) return;\s*if \(live && frame && ready\) enter\(false\);\s*else location\.replace\(location\.href\);/);
});

test('pages that need JavaScript say so without it', () => {
  for (const file of ['account.html', 'submit.html', 'submissions.html', 'admin.html', 'profile.html']) {
    assert.match(read(file), /<noscript><p class="noscript-note">This page needs JavaScript\./, file);
  }
  assert.match(read('play.html'), /<noscript><div class="stage-msg"><h2>This game needs JavaScript<\/h2>/);
  assert.match(read('play.html'), /<noscript><style>#feedback, #hud \{ display: none; \}<\/style><\/noscript>/);
  assert.match(read('index.html'), /<noscript><style>#feedback, \.card-info \{ display: none; \}<\/style><\/noscript>/);
  assert.match(read('scripts/seo.mjs'), /<noscript><style>#feedback \{ display: none; \}<\/style><\/noscript>/);
});

test('typed short addresses redirect to the real pages', () => {
  const { redirects } = JSON.parse(read('vercel.json'));
  for (const [source, destination] of [['/privacy', '/privacy.html'], ['/terms', '/terms.html'], ['/play', '/play.html']]) {
    assert.ok(redirects.some((r) => r.source === source && r.destination === destination && !r.has), source);
  }
});
