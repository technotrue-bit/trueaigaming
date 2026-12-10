// Speed helpers: the deferred Google tag, thumbnail copies and the cache headers. Run with `node --test scripts/perf.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GA_ID, gtagHtml, thumbVariantPath } from './perf.mjs';
import { GTAG_HTML, cardImgPriority } from './seo.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');

test('the Google tag keeps its queue and config, and no longer loads gtag.js from the HTML', () => {
  for (const html of [gtagHtml(), gtagHtml({ waitForGame: true }), GTAG_HTML]) {
    assert.ok(html.includes(`gtag('config', '${GA_ID}')`));
    assert.ok(html.includes('window.dataLayer = window.dataLayer || []'));
    assert.ok(html.includes(`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`));
    assert.ok(!/<script[^>]*\sasync\s+src=/.test(html), 'gtag.js must be added by the loader, not a blocking-order <script async src>');
  }
});

test('the home snippet loads on first touch or when idle; the play page waits for the game', () => {
  const home = gtagHtml();
  assert.match(home, /pointerdown/);
  assert.match(home, /requestIdleCallback/);
  const play = gtagHtml({ waitForGame: true });
  assert.ok(!/addEventListener\(e, load/.test(play));
  assert.match(play, /setTimeout\(load, 6000\)/);
  assert.match(play, /window\.__tagLoadGtag = load/);
});

test('index.html and play.html use the shared snippet marker', () => {
  assert.ok(read('index.html').includes('<!--__GTAG__-->'));
  assert.ok(read('play.html').includes('<!--__GTAG__-->'));
  assert.ok(!read('index.html').includes('googletagmanager'));
  assert.ok(!read('play.html').includes('googletagmanager'));
});

test('hashed assets are immutable and thumbnails revalidate soon; HTML is not given a long cache', () => {
  const config = JSON.parse(read('vercel.json'));
  const rule = (/** @type {string} */ source) => config.headers.find((/** @type {{ source: string }} */ h) => h.source === source);
  assert.equal(rule('/assets/(.*)').headers[0].value, 'public, max-age=31536000, immutable');
  assert.match(rule('/thumbs/(.*)').headers[0].value, /max-age=3600/);
  for (const h of config.headers) {
    if (h.source === '/(.*)') assert.ok(!h.headers.some((/** @type {{ key: string }} */ x) => x.key === 'Cache-Control'));
  }
});

test('thumbnail copy names and the first card image priority', () => {
  assert.equal(thumbVariantPath('/thumbs/x.png', 480), '/thumbs/x-480.webp');
  assert.match(cardImgPriority(0), /fetchpriority="high"/);
  assert.ok(!/fetchpriority/.test(cardImgPriority(1)));
  assert.match(cardImgPriority(2), /lazy/);
});

test('play.html bakes the game map and starts the frame early', () => {
  const html = read('play.html');
  assert.ok(html.includes('/*__GAME_MAP__*/{}'));
  assert.match(html, /window\.__tagEarlyFrame = f/);
});

test('the play page lays out the control strip before play.ts runs, so the game does not jump on load', () => {
  const css = read('src/style.css');
  // The strip offsets used to need .has-vp, which play.ts adds after it loads, so the frame moved (CLS 0.52 on desktop).
  assert.doesNotMatch(css, /\.has-vp(\.is-landscape)? \.frame-wrap/);
  assert.match(css, /\.play-body \.frame-wrap \{\s*top: calc\(env\(safe-area-inset-top, 0px\) \+ var\(--hud-hit\)\);/);
  assert.match(css, /@media \(orientation: landscape\) \{\s*html:not\(\.is-portrait\) \.frame-wrap \{/);
  assert.match(css, /@media \(orientation: landscape\) \{\s*html:not\(\.is-portrait\) \.hud \{/);
});
