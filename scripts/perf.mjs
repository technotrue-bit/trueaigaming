// Speed helpers shared by the build (scripts/seo.mjs, vite.config.ts): the deferred Google tag snippet and the
// smaller thumbnail copies for the home cards.
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GA_ID } from '../src/shared/ga-id.mjs';

export { GA_ID };

const ROOT = resolve(import.meta.dirname, '..');

/**
 * Google tag (GA4), loaded late so it does not compete with the page, or with the game on the play page.
 * The queue and the config call are set up at once, so every event sent before gtag.js arrives (page_view, play_clicked,
 * game_card_clicked...) is kept in dataLayer and sent when it loads.
 * gtag.js is fetched on the first touch/click/key/scroll, or once the page has loaded and is idle. On the play page
 * (`waitForGame`) it waits for the game's "ready" message (window.__tagLoadGtag()), or 6 s, so the game gets the line first.
 * @param {{ waitForGame?: boolean }} [opts]
 */
export function gtagHtml(opts = {}) {
  const later = opts.waitForGame
    ? `setTimeout(load, 6000);`
    : `addEventListener('load', function () { (window.requestIdleCallback || function (f) { setTimeout(f, 200); })(load, { timeout: 2500 }); });`;
  // A play page loaded as a live preview behind a game page (window.__tagPreview, set in play.html) starts the tag only
  // when the player presses Play ("tag:golive"), so a preview is never counted as a visit.
  const open = opts.waitForGame
    ? `(function () {
        function start() {
      gtag('js', new Date());
      gtag('config', '${GA_ID}');`
    : `gtag('js', new Date());
      gtag('config', '${GA_ID}');
      (function () {`;
  const close = opts.waitForGame
    ? `}
        if (window.__tagPreview) addEventListener('tag:golive', start, { once: true });
        else start();
      })();`
    : `})();`;
  return `<!-- Google tag (gtag.js), loaded after the page is idle or on first touch -->
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      ${open}
        var started = false;
        var events = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
        function load() {
          if (started) return;
          started = true;
          events.forEach(function (e) { removeEventListener(e, load, true); });
          var s = document.createElement('script');
          s.async = true;
          s.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_ID}';
          document.head.appendChild(s);
        }
        window.__tagLoadGtag = load;
        ${opts.waitForGame ? '' : `events.forEach(function (e) { addEventListener(e, load, { capture: true, passive: true }); });\n        `}${later}
      ${close}
    </script>`;
}

/** Widths of the smaller copies of each home-card thumbnail. The original (1280 px) is the largest candidate. */
export const THUMB_WIDTHS = [480, 800];

/** `/thumbs/x.png` -> `/thumbs/x-480.webp` @param {string} thumbnail @param {number} width */
export const thumbVariantPath = (thumbnail, width) => `${thumbnail.replace(/\.[a-z0-9]+$/i, '')}-${width}.webp`;

/**
 * Smaller WebP copies of a local thumbnail (generated at build and dev start, never committed; see .gitignore), so
 * a phone does not download a 1280 px image for a 340 px card. Skipped copies are fine: the srcset only lists
 * files that exist. The source is the PNG when there is one, so the card keeps its quality.
 * @param {{ thumbnail: string, thumbnailWebp?: string }[]} games
 */
export async function ensureThumbVariants(games) {
  /** @type {typeof import('sharp').default | undefined} */
  let sharp;
  for (const g of games) {
    if (!g.thumbnail.startsWith('/') || !g.thumbnailWebp) continue;
    const src = join(ROOT, 'public', g.thumbnail);
    if (!existsSync(src)) continue;
    const srcTime = statSync(src).mtimeMs;
    for (const width of THUMB_WIDTHS) {
      const out = join(ROOT, 'public', thumbVariantPath(g.thumbnail, width));
      if (existsSync(out) && statSync(out).mtimeMs >= srcTime) continue;
      sharp ??= (await import('sharp')).default;
      mkdirSync(join(out, '..'), { recursive: true });
      await sharp(src).resize({ width }).webp({ quality: 78, effort: 5 }).toFile(out);
    }
  }
}

/** The srcset for a card thumbnail from the copies that exist, or undefined. @param {{ thumbnail: string, thumbnailWebp?: string }} g */
export function thumbSrcset(g) {
  if (!g.thumbnailWebp || !g.thumbnail.startsWith('/')) return undefined;
  const parts = [];
  for (const width of THUMB_WIDTHS) {
    const p = thumbVariantPath(g.thumbnail, width);
    if (existsSync(join(ROOT, 'public', p))) parts.push(`${p} ${width}w`);
  }
  if (!parts.length) return undefined;
  parts.push(`${g.thumbnailWebp} 1280w`);
  return parts.join(', ');
}

/** The card's `sizes`: the grid is 340 px+ per card on a wide screen, the full width less margins on a phone. */
export const CARD_SIZES = '(min-width: 800px) 400px, calc(100vw - 2rem)';
