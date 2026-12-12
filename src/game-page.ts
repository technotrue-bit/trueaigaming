// Entry for the generated /games/<id>/ pages (see scripts/seo.mjs). The page itself is static HTML.
import { trackShares } from './analytics';
import './style.css';
import './game-page.css';
import { attachFeedback } from './feedback';
import { bootPage } from './shared/page-boot.mjs';

/**
 * Media gallery: a thumbnail button shows its slide in the big frame and hides the others. A video that is switched
 * away from is paused. Without this script only the first slide (the game's own picture) shows.
 */
function wireGallery(): void {
  const strip = document.querySelector<HTMLUListElement>('.gp-thumbs');
  if (!strip) return;
  strip.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button.gp-thumb');
    if (!button) return;
    const target = button.getAttribute('aria-controls');
    for (const thumb of strip.querySelectorAll<HTMLButtonElement>('button.gp-thumb')) {
      thumb.setAttribute('aria-pressed', String(thumb === button));
    }
    for (const slide of document.querySelectorAll<HTMLElement>('.gp-slide')) {
      const show = slide.id === target;
      slide.hidden = !show;
      if (!show) slide.querySelector('video')?.pause();
    }
  });
}

/**
 * Menu lists (modes and characters, when the game's content asks for a menu): each card opens on its own as a native
 * <details>; the Open all button above a list opens every card in it, or closes them all once they are all open.
 */
function wireMenus(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.gp-menu-all')) {
    const list = button.nextElementSibling;
    if (!list?.classList.contains('gp-menu')) continue;
    const items = [...list.querySelectorAll<HTMLDetailsElement>('details.gp-menu-item')];
    const sync = () => {
      const allOpen = items.every((d) => d.open);
      button.textContent = allOpen ? 'Close all' : 'Open all';
      button.setAttribute('aria-expanded', String(allOpen));
    };
    button.addEventListener('click', () => {
      const open = !items.every((d) => d.open);
      for (const d of items) d.open = open;
      sync();
    });
    for (const d of items) d.addEventListener('toggle', sync);
    button.hidden = false;
    sync();
  }
}

/**
 * Live preview: on a hosted game's page, the game itself loads and plays behind the page (its first screen, silent and
 * not counted as a visit), and pressing Play brings it forward to fill the window, already loaded. The address changes
 * to the play page's, so a refresh or a shared link still lands in the game, and Back (the browser's or the game's
 * back button) returns to this page with the game still behind it.
 *
 * Left off, so Play simply opens the play page as before, for games hosted elsewhere, when the visitor asked for less
 * motion or to save data, on a slow connection, and on devices that report under 4 GB of memory. After a few minutes
 * without Play the game is unloaded, so a page left open doesn't keep a phone busy.
 */
const LIVE_IDLE_MS = 3 * 60 * 1000;

function canRunLivePreview(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (nav.connection?.saveData) return false;
  if (/^(slow-2g|2g|3g)$/.test(nav.connection?.effectiveType ?? '')) return false;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 4) return false;
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function wireLivePreview(): void {
  const play = document.querySelector<HTMLAnchorElement>('a.gp-play');
  const href = play?.getAttribute('href') ?? '';
  if (!play || !href.startsWith('/play.html?') || !canRunLivePreview()) return;
  const body = document.body;
  const playUrl = new URL(href, location.href);
  const previewUrl = new URL(playUrl);
  previewUrl.searchParams.set('preview', '1');

  let live: HTMLDivElement | null = null;
  let frame: HTMLIFrameElement | null = null;
  let idleTimer = 0;
  let playing = false;
  let launchTimer = 0;

  const send = (type: string) => frame?.contentWindow?.postMessage({ type }, location.origin);

  function drop(): void {
    if (playing || !live) return;
    live.remove();
    live = frame = null;
    body.classList.remove('has-live');
  }

  function create(): void {
    if (live) return;
    frame = document.createElement('iframe');
    frame.src = previewUrl.pathname + previewUrl.search;
    frame.title = `${document.querySelector('.gp-title')?.textContent ?? 'Game'} (playing behind this page)`;
    // No autoplay here: the game stays silent behind the page. Its sound starts with the first tap inside it.
    frame.setAttribute('allow', 'fullscreen; gamepad; clipboard-write; accelerometer; gyroscope; screen-wake-lock; web-share; xr-spatial-tracking');
    frame.setAttribute('allowfullscreen', '');
    frame.tabIndex = -1;
    frame.inert = true;
    const shade = document.createElement('div');
    shade.className = 'gp-live-shade';
    live = document.createElement('div');
    live.className = 'gp-live';
    live.setAttribute('aria-hidden', 'true');
    live.append(frame, shade);
    frame.addEventListener('load', () => live?.classList.add('is-shown'), { once: true });
    body.append(live);
    body.classList.add('has-live');
    idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  function enter(): void {
    if (!live || !frame || playing) return;
    playing = true;
    clearTimeout(idleTimer);
    live.classList.add('is-shown');
    live.removeAttribute('aria-hidden');
    body.classList.add('is-launching');
    history.pushState({ tagPlay: true }, '', playUrl.pathname + playUrl.search);
    send('tag:go');
    clearTimeout(launchTimer);
    launchTimer = window.setTimeout(() => {
      if (!playing || !frame) return;
      body.classList.add('is-playing');
      frame.inert = false;
      frame.tabIndex = 0;
      frame.focus();
    }, 550);
  }

  function leave(): void {
    if (!playing || !live || !frame) return;
    playing = false;
    clearTimeout(launchTimer);
    send('tag:stop');
    frame.inert = true;
    frame.tabIndex = -1;
    live.setAttribute('aria-hidden', 'true');
    body.classList.remove('is-playing', 'is-launching');
    play?.focus({ preventScroll: true });
    idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  play.addEventListener('click', (event) => {
    if (!live || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    enter();
  });
  window.addEventListener('message', (event: MessageEvent) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin) return;
    const type = (event.data as { type?: unknown } | null)?.type;
    // The game's back button: step back through history, so the address goes back too (popstate does the rest).
    if (type === 'tag:exit' && playing) history.back();
    // The play page finished loading after Play was pressed: tell it again.
    else if (type === 'tag:preview-ready' && playing) send('tag:go');
  });
  window.addEventListener('popstate', () => {
    if (playing) leave();
  });
  // Coming back to this page from the browser's cache after leaving it some other way: start clean.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && playing) {
      playing = false;
      body.classList.remove('is-playing', 'is-launching');
    }
  });

  // Let the page itself load first, then start the game behind it.
  const start = () => (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300)))(create, { timeout: 1500 });
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

bootPage({
  bind: [
    () =>
      attachFeedback(document.getElementById('feedback') as HTMLButtonElement, {
        currentGame: () => document.body.dataset.game,
      }),
    () => trackShares(() => document.body.dataset.game),
    wireMenus,
    wireLivePreview,
  ],
  setup: wireGallery,
  onError() {
    // Feedback, share tracking, the gallery, the menus and the live preview must not blank a static game page.
  },
});
