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
 * Live preview: on a hosted game's page, the game itself loads quietly (silent and not counted as a visit) and, once
 * its first screen is up, plays inside the first big picture of the gallery, so visitors see it running. Pressing Play,
 * or tapping the game there, opens it out of that picture to fill the window, already loaded. The address changes to
 * the play page's, so a refresh or a shared link still lands in the game, and Back (the browser's or the game's back
 * button) closes it down onto the picture again.
 *
 * Left off, so the picture stays and Play simply opens the play page as before, for games hosted elsewhere, when the
 * visitor asked for less motion or to save data, on a slow connection, and on devices that report under 4 GB of
 * memory. After a few minutes without Play the game is unloaded and the picture comes back, so a page left open
 * doesn't keep a phone busy.
 */
const LIVE_IDLE_MS = 3 * 60 * 1000;
const LIVE_OPEN_MS = 480;
const LIVE_CLOSE_MS = 420;
/** How long a visitor stays on a game's page before its game starts loading in the picture. */
const LIVE_SETTLE_MS = 1200;
/** Snappy and liquid: off the mark at once, then a long soft settle, like a drop spreading. */
const LIVE_EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

function canRunLivePreview(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (nav.connection?.saveData) return false;
  if (/^(slow-2g|2g|3g)$/.test(nav.connection?.effectiveType ?? '')) return false;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 4) return false;
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function wireLivePreview(): void {
  const play = document.querySelector<HTMLAnchorElement>('a.gp-play');
  const stage = document.querySelector<HTMLElement>('.gp-stage');
  const firstSlide = document.getElementById('gp-slide-0');
  const href = play?.getAttribute('href') ?? '';
  if (!play || !stage || !firstSlide || !href.startsWith('/play.html?') || !canRunLivePreview()) return;
  const body = document.body;
  const playUrl = new URL(href, location.href);
  const previewUrl = new URL(playUrl);
  previewUrl.searchParams.set('preview', '1');

  let live: HTMLDivElement | null = null;
  let frame: HTMLIFrameElement | null = null;
  let idleTimer = 0;
  let playing = false;
  /** The play page in the frame has loaded and said so. Until then Play just opens the play page as before. */
  let ready = false;
  let moveTimer = 0;

  const send = (type: string) => frame?.contentWindow?.postMessage({ type }, location.origin);

  /* While the game loads, Play now counts up ("Loading 42%") and fills, then reads Play now again once the game's first
     screen is up. The games don't report their own progress, so the number follows how long this game took to load on
     this device last time (8 seconds the first time): about 90% at that time, never 100% until the game says it's ready.
     If it never does, the button goes back to Play now after a while. Play still works while it counts. */
  const loadKey = `tag:load-ms:${playUrl.searchParams.get('id') ?? ''}`;
  const label = [...play.childNodes].reverse().find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  const playText = label?.textContent ?? ' Play now';
  let loadStart = 0;
  let loadTimer = 0;
  let loadShown = -1;

  function expectedLoadMs(): number {
    try {
      const v = Number(localStorage.getItem(loadKey));
      if (Number.isFinite(v) && v > 0) return Math.min(30000, Math.max(1500, v));
    } catch {
      // No storage: use the first-time guess.
    }
    return 8000;
  }

  function showLoading(): void {
    if (!label) return;
    loadStart = performance.now();
    loadShown = -1;
    const expected = expectedLoadMs();
    play!.classList.add('is-loading');
    play!.setAttribute('aria-busy', 'true');
    const tick = () => {
      const t = performance.now() - loadStart;
      if (t > expected * 3 + 15000) return doneLoading(false);
      const pct = Math.min(99, Math.floor(99 * (1 - Math.exp((-2.3 * t) / expected))));
      if (pct !== loadShown) {
        loadShown = pct;
        label.textContent = ` Loading ${pct}%`;
        play!.style.setProperty('--load', `${pct}%`);
      }
      loadTimer = window.setTimeout(tick, 100);
    };
    tick();
  }

  function doneLoading(loaded: boolean): void {
    if (!label || !play!.classList.contains('is-loading') || label.textContent === ' Loading 100%') return;
    clearTimeout(loadTimer);
    if (loaded) {
      try {
        localStorage.setItem(loadKey, String(Math.round(performance.now() - loadStart)));
      } catch {
        // Not remembered: next time starts from the first-time guess.
      }
    }
    const finish = () => {
      play!.classList.remove('is-loading');
      play!.removeAttribute('aria-busy');
      play!.style.removeProperty('--load');
      label.textContent = playText;
    };
    if (!loaded) return finish();
    // Show it reach 100% for a moment, then Play now.
    label.textContent = ' Loading 100%';
    play!.style.setProperty('--load', '100%');
    loadTimer = window.setTimeout(finish, 400);
  }

  /** Sit the game exactly over the first big picture (page coordinates, so it scrolls with the page by itself). */
  function placeOnPicture(): void {
    if (!live) return;
    const r = stage!.getBoundingClientRect();
    live.style.setProperty('--x', `${r.left + scrollX}px`);
    live.style.setProperty('--y', `${r.top + scrollY}px`);
    live.style.setProperty('--w', `${r.width}px`);
    live.style.setProperty('--h', `${r.height}px`);
    live.style.setProperty('--r', getComputedStyle(stage!).borderRadius);
  }

  /**
   * Where the opening starts: the whole-window game shrunk (transform only, so the phone's graphics chip does the work)
   * until it just covers the big picture, and cut down to the picture's shape with its rounded corners. Both ease out to
   * the full window together, so the game swells out of the picture instead of being uncovered.
   */
  function startOnPicture(): { transform: string; clip: string; mid: string } {
    const r = stage!.getBoundingClientRect();
    const W = innerWidth, H = innerHeight;
    const s = Math.max(r.width / W, r.height / H);
    const x = r.left + r.width / 2 - (s * W) / 2;
    const y = r.top + r.height / 2 - (s * H) / 2;
    const side = Math.max(0, W / 2 - r.width / (2 * s));
    const top = Math.max(0, H / 2 - r.height / (2 * s));
    const radius = parseFloat(getComputedStyle(stage!).borderTopLeftRadius) || 16;
    return {
      transform: `translate(${x}px, ${y}px) scale(${s})`,
      clip: `inset(${top}px ${side}px round ${radius / s}px)`,
      // Partway out the corners swell round, like a drop spreading, before they flatten into the screen's edges.
      mid: `inset(${top * 0.35}px ${side * 0.35}px round ${Math.min(W, H) * 0.12}px)`,
    };
  }

  /** The page behind the game: everything in <body> but the game and scripts. */
  function pageEls(): HTMLElement[] {
    return [...body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== live && el.tagName !== 'SCRIPT');
  }

  /** The page behind sinks back and fades as the game comes forward (and rises again as it goes back). */
  function pageFrames(): { el: HTMLElement; frames: Keyframe[] }[] {
    const r = stage!.getBoundingClientRect();
    return pageEls().map((el) => {
      const box = el.getBoundingClientRect();
      // Sink toward the picture, so the page seems to fall away behind the game growing out of it.
      const origin = `${r.left + r.width / 2 - box.left}px ${r.top + r.height / 2 - box.top}px`;
      return {
        el,
        frames: [
          { opacity: 1, transform: 'scale(1)', transformOrigin: origin },
          { opacity: 0, transform: 'scale(0.9)', transformOrigin: origin },
        ],
      };
    });
  }

  /**
   * Where everything is right now while a move is playing, so a quick tap back the other way turns the move around from
   * there instead of jumping to its start. Null when nothing is moving.
   */
  function whereNow(): { transform: string; clip: string; page: Map<HTMLElement, Keyframe> } | null {
    if (!live || !moves.some((a) => a.playState === 'running')) return null;
    const cs = getComputedStyle(live);
    const page = new Map<HTMLElement, Keyframe>();
    for (const el of pageEls()) {
      const s = getComputedStyle(el);
      page.set(el, { opacity: s.opacity, transform: s.transform === 'none' ? 'scale(1)' : s.transform });
    }
    return { transform: cs.transform === 'none' ? 'none' : cs.transform, clip: cs.clipPath === 'none' ? 'inset(0px 0px round 0px)' : cs.clipPath, page };
  }

  let moves: Animation[] = [];
  function stopMoves(): void {
    for (const a of moves) a.cancel();
    moves = [];
  }

  /** Show the game in the picture only while the first slide is the one showing (not a screenshot or video). */
  function syncShown(): void {
    live?.classList.toggle('is-hidden-slide', firstSlide!.hasAttribute('hidden'));
  }

  function drop(): void {
    if (playing || !live) return;
    live.remove();
    live = frame = null;
    ready = false;
    doneLoading(false);
  }

  function create(): void {
    if (live) return;
    frame = document.createElement('iframe');
    frame.src = previewUrl.pathname + previewUrl.search;
    frame.title = `${document.querySelector('.gp-title')?.textContent ?? 'Game'} preview`;
    // No autoplay here: the game stays silent in the picture. Its sound starts with the first tap inside it.
    frame.setAttribute('allow', 'fullscreen; gamepad; clipboard-write; accelerometer; gyroscope; screen-wake-lock; web-share; xr-spatial-tracking');
    frame.setAttribute('allowfullscreen', '');
    frame.tabIndex = -1;
    frame.inert = true;
    live = document.createElement('div');
    live.className = 'gp-live';
    live.setAttribute('aria-hidden', 'true');
    live.append(frame);
    // A tap on the game in the picture plays it, like the Play button.
    live.addEventListener('click', () => {
      if (!playing && ready) enter();
    });
    placeOnPicture();
    syncShown();
    body.append(live);
    showLoading();
    idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  /** push: add the play page's address to history. Off when Forward has already put the address back. */
  function enter(push = true): void {
    if (!live || !frame || playing) return;
    playing = true;
    clearTimeout(idleTimer);
    clearTimeout(moveTimer);
    live.removeAttribute('aria-hidden');
    // Fill the window at once, shrunk onto the picture, then swell out to the whole window while the page sinks back.
    // A quick Play right after going back turns the closing around from wherever it has got to.
    const now = whereNow();
    stopMoves();
    const from = startOnPicture();
    body.classList.remove('is-closing');
    body.classList.add('is-launching');
    const opts = { duration: LIVE_OPEN_MS, easing: LIVE_EASE };
    moves = [
      live.animate(
        now
          ? [
              { transform: now.transform, clipPath: now.clip },
              { transform: 'none', clipPath: 'inset(0px 0px round 0px)' },
            ]
          : [
              { transform: from.transform, clipPath: from.clip, offset: 0 },
              { clipPath: from.mid, offset: 0.45 },
              { transform: 'none', clipPath: 'inset(0px 0px round 0px)', offset: 1 },
            ],
        { ...opts, fill: 'backwards' },
      ),
      ...pageFrames().map(({ el, frames }) => {
        const at = now?.page.get(el);
        return el.animate(at ? [{ ...frames[0], ...at }, frames[1]] : frames, { duration: LIVE_OPEN_MS * 0.7, easing: LIVE_EASE });
      }),
    ];
    if (push) history.pushState({ tagPlay: true }, '', playUrl.pathname + playUrl.search);
    send('tag:go');
    moveTimer = window.setTimeout(() => {
      if (!playing || !frame) return;
      moves = [];
      body.classList.add('is-playing');
      frame.inert = false;
      frame.tabIndex = 0;
      frame.focus();
    }, LIVE_OPEN_MS + 50);
  }

  function leave(): void {
    if (!playing || !live || !frame) return;
    playing = false;
    clearTimeout(moveTimer);
    send('tag:stop');
    frame.inert = true;
    frame.tabIndex = -1;
    live.setAttribute('aria-hidden', 'true');
    // Shrink back down onto the big picture while the page rises again, then the game sits in it as before.
    // Going back mid-opening turns it around from wherever it has got to.
    const now = whereNow();
    stopMoves();
    body.classList.remove('is-playing');
    placeOnPicture();
    const to = startOnPicture();
    body.classList.add('is-closing');
    body.classList.remove('is-launching');
    const opts = { duration: LIVE_CLOSE_MS, easing: LIVE_EASE };
    const shrink = live.animate(
      now
        ? [
            { transform: now.transform, clipPath: now.clip },
            { transform: to.transform, clipPath: to.clip },
          ]
        : [
            { transform: 'none', clipPath: 'inset(0px 0px round 0px)', offset: 0 },
            { clipPath: to.mid, offset: 0.55 },
            { transform: to.transform, clipPath: to.clip, offset: 1 },
          ],
      { ...opts, fill: 'forwards' },
    );
    moves = [
      shrink,
      ...pageFrames().map(({ el, frames }) => {
        const at = now?.page.get(el);
        return el.animate(at ? [{ ...frames[1], ...at }, frames[0]] : [...frames].reverse(), { duration: LIVE_CLOSE_MS, easing: LIVE_EASE });
      }),
    ];
    shrink.finished.then(
      () => {
        body.classList.remove('is-closing');
        stopMoves();
      },
      () => {},
    );
    play?.focus({ preventScroll: true });
    idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  play.addEventListener('click', (event) => {
    if (!live || !ready || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    enter();
  });
  window.addEventListener('message', (event: MessageEvent) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== location.origin) return;
    const type = (event.data as { type?: unknown } | null)?.type;
    // The game's back button: step back through history, so the address goes back too (popstate does the rest).
    if (type === 'tag:exit' && playing) history.back();
    else if (type === 'tag:preview-ready') ready = true;
    // The game's first screen is up: show it playing in the picture (never its blank loading screen).
    else if (type === 'tag:preview-shown') {
      live?.classList.add('is-shown');
      doneLoading(true);
    }
  });
  window.addEventListener('popstate', (event) => {
    if (playing) {
      leave();
      return;
    }
    // Forward again after Back: the address is the play page's once more, so the game must be on screen to match it.
    // Open the game in the picture if it is still loaded; otherwise load the play page the address names.
    if ((event.state as { tagPlay?: unknown } | null)?.tagPlay !== true) return;
    if (live && frame && ready) enter(false);
    else location.replace(location.href);
  });
  // Coming back to this page from the browser's cache after leaving it some other way: start clean.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && playing) {
      playing = false;
      body.classList.remove('is-playing', 'is-launching', 'is-closing');
    }
  });
  // Keep the game on the picture as the layout changes (rotation, window size, fonts, the gallery's thumbnails).
  new ResizeObserver(() => !playing && placeOnPicture()).observe(stage);
  addEventListener('resize', () => !playing && placeOnPicture());
  new MutationObserver(syncShown).observe(firstSlide, { attributes: true, attributeFilter: ['hidden'] });

  /* Start the game only once the visitor has settled on this page: the page has loaded, its move in has finished, and
     they've stayed a moment. Someone tapping quickly in and out never sets a game loading on the way through, which
     would slow every page after it. Leaving cancels a start that hasn't happened yet. */
  let startTimer = 0;
  const idle = (f: () => void) => (window.requestIdleCallback ?? ((g: () => void) => setTimeout(g, 300)))(f, { timeout: 1500 });
  const startSoon = () => {
    clearTimeout(startTimer);
    startTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') idle(create);
    }, LIVE_SETTLE_MS);
  };
  if (document.readyState === 'complete') startSoon();
  else window.addEventListener('load', startSoon, { once: true });
  window.addEventListener('pagehide', () => clearTimeout(startTimer));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && !live) startSoon();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !live) startSoon();
  });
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
