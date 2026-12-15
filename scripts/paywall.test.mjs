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
  assert.match(read('play.html'), /if \(!g \|\| g\.p \|\| params\.get\('paywall'\)\) return;/);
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

test('switched on, a paid game card and page show grayed out with Buy now; free games are unchanged', async () => {
  const { file, done } = pricedList();
  const before = process.env.VITE_PAYWALL_ENABLED;
  try {
    process.env.VITE_PAYWALL_ENABLED = 'true';
    const { cardHtml } = await import('./seo.mjs');
    const games = loadGames(file);
    const g = games.find((x) => x.id === 'flag-catch');
    const card = cardHtml(g, 0);
    assert.match(card, /<li class="card is-locked" data-lock="" data-game="flag-catch">/);
    assert.match(card, /<span class="lock-badge"><span aria-hidden="true">🔒 <\/span>Buy now · \$4\.99<\/span>/);
    assert.match(card, /<span class="when-open">Play now<\/span><span class="when-locked">Buy now · \$4\.99<\/span>/);
    const page = gamePageHtml(g);
    assert.match(page, /<article class="gp-game is-locked" data-lock="" data-game="flag-catch">/);
    assert.ok(page.includes('<span class="when-locked">Buy now · $4.99</span>'));
    const free = games.find((x) => x.id === 'super-star-party');
    assert.ok(!cardHtml(free, 0).includes('is-locked'));
    assert.ok(!cardHtml(free, 0).includes('Buy now'));
  } finally {
    if (before === undefined) delete process.env.VITE_PAYWALL_ENABLED;
    else process.env.VITE_PAYWALL_ENABLED = before;
    done();
  }
});

test("every game with an offline copy has a /g/<id>/ address that passes through to the game's own site", () => {
  const copies = [...read('src/offline.ts').matchAll(/^\s+'([a-z0-9-]+)': '(https:\/\/[^']+)',$/gm)].map((m) => [m[1], m[2]]);
  assert.ok(copies.length > 0);
  const vercel = JSON.parse(read('vercel.json'));
  const games = JSON.parse(read('public/games.json'));
  for (const [id, site] of copies) {
    assert.equal(games.find((g) => g.id === id)?.playUrl, site);
    assert.ok(vercel.rewrites.some((r) => r.source === `/g/${id}/:path*` && r.destination === `${site}/:path*`));
    assert.ok(vercel.rewrites.some((r) => r.source === `/g/${id}/` && r.destination === `${site}/`));
    assert.ok(vercel.redirects.some((r) => r.source === `/g/${id}` && r.destination === `/g/${id}/`));
  }
  // The copy gets its own page rules after the site-wide ones, so they are the ones that apply to it.
  const sources = vercel.headers.map((h) => h.source);
  assert.ok(sources.lastIndexOf('/g/(.*)') > sources.indexOf('/(.*)'));
});

test('the offline worker keeps only this site, never the API, and only acts for a game copy', () => {
  const sw = read('public/sw.js');
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return false;/);
  assert.match(sw, /if \(url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw, /\/\^\\\/g\\\/\[a-z0-9-\]\+\\\/\$\/\.test\(msg\.game\)/);
  assert.doesNotMatch(sw, /importScripts|eval\(/);
});

test('a bought game plays from the site copy, and the play page offers it offline only after the lock', () => {
  const play = read('src/play.ts');
  const lock = play.indexOf('await unlockGame(game, frameWrap)');
  assert.ok(lock > 0 && lock < play.indexOf('game = withLocalCopy(game)'));
  assert.ok(play.indexOf('offerOffline(game, offlineBtn, stage)') > lock);
  assert.match(read('play.html'), /<button id="offline" class="hud-btn" type="button" aria-label="Play offline" hidden>/);
});

test('tapping a locked game card opens the buy pop-up before any other click handler can leave the page', () => {
  const home = read('src/home.ts');
  assert.match(home, /closest<HTMLLIElement>\('li\.card\.is-locked\[data-game\]'\)/);
  assert.match(home, /event\.preventDefault\(\);[\s\S]*import\('\.\/buy-popup'\)/);
  assert.match(home, /\{ capture: true \}/);
  // The grid's own tap handler steps aside for a tap that was already handled.
  assert.match(home, /if \(event\.defaultPrevented \|\| event\.button !== 0\) return;/);
});

test('the buy pop-up shows screenshots, price and how to pay, and checkout only goes to Stripe', () => {
  const pop = read('src/buy-popup.ts');
  for (const part of ['How to pay', 'priceText(cents)', 'paywall-perks', "'Sign in to buy'", 'startCheckout(game.id, buy, status)']) {
    assert.ok(pop.includes(part), `pop-up is missing ${part}`);
  }
  // Pictures come only from this site's own paths, read from the game's built page.
  assert.match(pop, /src\.startsWith\('\/'\) && !src\.startsWith\('\/\/'\)/);
  assert.match(pop, /querySelectorAll\('figure\.gp-slide'\)/);
  assert.match(read('src/paywall.ts'), /if \(!url\.startsWith\('https:\/\/checkout\.stripe\.com\/'\)\) throw/);
  // The game page still carries the parts the pop-up reads.
  const page = gamePageHtml(loadGames().find((g) => g.id === 'flag-catch'));
  for (const sel of ['class="gp-slide"', 'class="gp-by"', 'class="gp-facts"']) assert.ok(page.includes(sel), `game page lost ${sel}`);
});
