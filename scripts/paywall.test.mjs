// Paid games: the price list the server charges from matches games.json, and a paid game never starts or shows its
// own address before the play page has checked the player owns it (src/paywall.ts). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PAID_GAMES } from '../server/paid-games.mjs';
import { gamePageHtml, loadGames } from './seo.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');

test('games.json prices and the server price list name the same games at the same prices', () => {
  const games = JSON.parse(read('public/games.json'));
  const priced = Object.fromEntries(games.filter((g) => g.priceCents !== undefined).map((g) => [g.id, g.priceCents]));
  const server = Object.fromEntries(Object.entries(PAID_GAMES).map(([id, g]) => [id, g.cents]));
  assert.deepEqual(priced, server);
});

test('the paywall is switched off: nothing on the site is for sale yet', () => {
  assert.deepEqual(Object.keys(PAID_GAMES), []);
  assert.ok(!JSON.parse(read('public/games.json')).some((g) => g.priceCents !== undefined));
});

test('play.html never starts a paid game (or the demo lock) early', () => {
  assert.match(read('play.html'), /if \(!g \|\| g\.p \|\| params\.get\('paywall'\) === 'demo'\) return;/);
  assert.match(read('vite.config.ts'), /\.\.\.size\(g\.priceCents, 'p'\)/);
});

test('the play page waits on the lock before it makes the game frame', () => {
  const play = read('src/play.ts');
  const lock = play.indexOf('await unlockGame(game, frameWrap)');
  assert.ok(lock > 0 && lock < play.indexOf("el('iframe', {"));
});

test('demo lock is for previews only', () => {
  assert.match(read('src/paywall.ts'), /host !== 'trueaigaming\.com' && host !== 'www\.trueaigaming\.com'/);
});

/** games.json with Flag Pop priced, in a temporary folder. */
function pricedList() {
  const dir = mkdtempSync(join(tmpdir(), 'paywall-'));
  const games = JSON.parse(read('public/games.json')).map((g) => (g.id === 'flag-catch' ? { ...g, priceCents: 499 } : g));
  const file = join(dir, 'games.json');
  writeFileSync(file, JSON.stringify(games));
  return { file, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('a price in games.json shows nothing while the switch is off', () => {
  const { file, done } = pricedList();
  const before = process.env.VITE_PAYWALL_ENABLED;
  try {
    delete process.env.VITE_PAYWALL_ENABLED;
    const g = loadGames(file).find((x) => x.id === 'flag-catch');
    assert.equal(g?.priceCents, undefined);
    const html = gamePageHtml(g);
    assert.ok(!html.includes('data-paid'));
    assert.ok(html.includes('<li>Free</li>'));
  } finally {
    if (before === undefined) delete process.env.VITE_PAYWALL_ENABLED;
    else process.env.VITE_PAYWALL_ENABLED = before;
    done();
  }
});

test('switched on, a paid game page shows its price and hides the game address', () => {
  const { file, done } = pricedList();
  const before = process.env.VITE_PAYWALL_ENABLED;
  try {
    process.env.VITE_PAYWALL_ENABLED = 'true';
    const games = loadGames(file);
    const g = games.find((x) => x.id === 'flag-catch');
    assert.equal(g?.priceCents, 499);
    const html = gamePageHtml(g);
    assert.ok(html.includes('data-paid=""'));
    assert.ok(html.includes('<li>$4.99 to unlock</li>'));
    assert.ok(!html.includes('Open in a new tab'));
    // Free games stay free.
    const free = games.find((x) => x.id === 'super-star-party');
    assert.equal(free?.priceCents, undefined);
    assert.ok(gamePageHtml(free).includes('Open in a new tab'));
  } finally {
    if (before === undefined) delete process.env.VITE_PAYWALL_ENABLED;
    else process.env.VITE_PAYWALL_ENABLED = before;
    done();
  }
});
