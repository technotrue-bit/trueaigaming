// Entry for the generated /games/<id>/ pages (see scripts/seo.mjs). The page itself is static HTML.
import { trackShares } from './analytics';
import './style.css';
import './game-page.css';
import { attachFeedback } from './feedback';
import { bootPage } from './shared/page-boot.mjs';
import { createDockEntry } from './shared/dock-entry.mjs';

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
  const card = document.querySelector<HTMLElement>('.gp-game');
  if (!play || !stage || !firstSlide || !card || !href.startsWith('/play.html?')) return;
  /** Load the game in the picture by itself. Off, the game still loads when the visitor swipes the card to play in it. */
  const auto = canRunLivePreview();
  const body = document.body;
  const dock = makeDock(document.querySelector('.gp-title')?.textContent ?? 'the game');
  const dockScreen = dock.querySelector<HTMLElement>('.gp-dock-screen')!;
  // On the page itself, not in the card: it covers the whole screen, and nothing around it may move or clip it.
  body.append(dock);
  /** Swiped on a phone: the game plays on the whole screen, over the page, with a slim strip to go back to the card. */
  let docked = false;
  /** Play the game in the card as soon as the play page in the frame says it's listening. */
  let goWhenReady = false;
  /* The history entry for the game on the whole screen, so the phone's own Back puts it back in its card. It waits for
     the page to have just been touched (a tap in the game counts), because Safari hides an entry added by a swipe and
     its Back then skips this page too, all the way to the home page (shared/dock-entry.mjs). Browsers without
     navigator.userActivation add it at once, as before. */
  const dockEntry = createDockEntry({
    touched: () => navigator.userActivation?.isActive ?? true,
    add: () => {
      if (docked && !playing) history.pushState({ tagDock: true }, '');
    },
    every: (look, ms) => window.setInterval(look, ms),
    stop: (id) => clearInterval(id),
  });
  /** Where the game sits on the page: the card's screen while it plays there, otherwise the first big picture. */
  const anchor = () => (docked ? dockScreen : stage);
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

  const send = (type: string, extra: Record<string, unknown> = {}) => frame?.contentWindow?.postMessage({ type, ...extra }, location.origin);
  /** DS mode (the game's upright two-screen layout) while the game plays in the card; card hides the play page's controls. */
  const sendDs = (on: boolean, inCard: boolean) => send('tag:ds', { on, card: inCard });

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
    const box = anchor();
    const r = pageBox(box);
    live.style.setProperty('--x', `${r.x}px`);
    live.style.setProperty('--y', `${r.y}px`);
    live.style.setProperty('--w', `${r.w}px`);
    live.style.setProperty('--h', `${r.h}px`);
    live.style.setProperty('--r', getComputedStyle(box).borderRadius);
  }

  /**
   * Where the opening starts: the whole-window game shrunk (transform only, so the phone's graphics chip does the work)
   * until it just covers the big picture, and cut down to the picture's shape with its rounded corners. Both ease out to
   * the full window together, so the game swells out of the picture instead of being uncovered.
   */
  function startOnPicture(): { transform: string; clip: string; mid: string } {
    const r = anchor().getBoundingClientRect();
    const W = innerWidth, H = innerHeight;
    const s = Math.max(r.width / W, r.height / H);
    const x = r.left + r.width / 2 - (s * W) / 2;
    const y = r.top + r.height / 2 - (s * H) / 2;
    const side = Math.max(0, W / 2 - r.width / (2 * s));
    const top = Math.max(0, H / 2 - r.height / (2 * s));
    const radius = parseFloat(getComputedStyle(anchor()).borderTopLeftRadius) || 16;
    return {
      transform: `translate(${x}px, ${y}px) scale(${s})`,
      clip: `inset(${top}px ${side}px round ${radius / s}px)`,
      // Partway out the corners swell round, like a drop spreading, before they flatten into the screen's edges.
      mid: `inset(${top * 0.35}px ${side * 0.35}px round ${Math.min(W, H) * 0.12}px)`,
    };
  }

  /** The page behind the game: everything in <body> but the game and scripts. */
  function pageEls(): HTMLElement[] {
    return [...body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== live && el !== dock && el.tagName !== 'SCRIPT');
  }

  /** The page behind sinks back and fades as the game comes forward (and rises again as it goes back). */
  function pageFrames(): { el: HTMLElement; frames: Keyframe[] }[] {
    const r = anchor().getBoundingClientRect();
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
    if (playing || docked || !live) return;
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
      if (!playing && !docked && ready) enter();
    });
    placeOnPicture();
    syncShown();
    body.append(live);
    showLoading();
    idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  /** Let the visitor play the game where it sits (in the card), or stop that. */
  function setHands(on: boolean): void {
    if (!live || !frame) return;
    frame.inert = !on;
    frame.tabIndex = on ? 0 : -1;
    if (on) live.removeAttribute('aria-hidden');
    else live.setAttribute('aria-hidden', 'true');
  }

  /** The game in the card starts for real: a visit is counted, saves are written, and DS mode comes on. */
  function goInCard(): void {
    if (!docked || !ready) {
      goWhenReady = docked;
      return;
    }
    goWhenReady = false;
    send('tag:go');
    sendDs(true, true);
  }

  /**
   * The game's box on the screen (box, viewport coordinates) shrunk until it just covers the rect r, and cut down to r's
   * shape with its rounded corners: where a pop out of r starts, or where a shrink back into it ends. Transform only (from
   * the box's top left corner), so the phone's graphics chip does the work. mid: partway, the corners swell round like a
   * drop spreading before they flatten into the box's edges.
   */
  function onRect(r: DOMRect, box: { x: number; y: number; w: number; h: number }, radius: number): { transform: string; clip: string; mid: string } {
    const s = Math.max(r.width / box.w, r.height / box.h) || 1;
    const x = r.left + r.width / 2 - (s * box.w) / 2 - box.x;
    const y = r.top + r.height / 2 - (s * box.h) / 2 - box.y;
    const side = Math.max(0, box.w / 2 - r.width / (2 * s));
    const top = Math.max(0, box.h / 2 - r.height / (2 * s));
    return {
      transform: `translate(${x}px, ${y}px) scale(${s})`,
      clip: `inset(${top}px ${side}px round ${radius / s}px)`,
      mid: `inset(${top * 0.35}px ${side * 0.35}px round ${Math.min(box.w, box.h) * 0.12}px)`,
    };
  }

  /** The pop out to the whole screen, or the shrink back into the picture, while it plays (null when nothing is moving). */
  let dockMoves: Animation[] = [];
  function stopDockMoves(): { transform: string; clip: string } | null {
    if (!live || !dockMoves.some((a) => a.playState === 'running')) {
      for (const a of dockMoves) a.cancel();
      dockMoves = [];
      return null;
    }
    const cs = getComputedStyle(live);
    const at = { transform: cs.transform === 'none' ? 'none' : cs.transform, clip: cs.clipPath === 'none' ? 'inset(0px 0px round 0px)' : cs.clipPath };
    for (const a of dockMoves) a.cancel();
    dockMoves = [];
    return at;
  }

  /** The page under the game sinks back and dims as the game pops out (and rises again as it goes back in). */
  function sinkFrames(r: DOMRect): { el: HTMLElement; frames: Keyframe[] }[] {
    return pageEls().map((el) => {
      const box = el.getBoundingClientRect();
      const origin = `${r.left + r.width / 2 - box.left}px ${r.top + r.height / 2 - box.top}px`;
      return {
        el,
        frames: [
          { opacity: 1, transform: 'scale(1)', transformOrigin: origin },
          { opacity: 0.25, transform: 'scale(0.92)', transformOrigin: origin },
        ],
      };
    });
  }

  /**
   * Swiped on a phone: the game pops out of its picture, snappy and liquid, to play in DS mode on the whole screen (edge
   * to edge inside the phone's safe areas, so it also fills a home screen app), with only a slim strip on top to go
   * back. It starts exactly where the picture is (even part way through the swipe) and swells to the screen while the
   * page sinks back behind it. push: add a history entry (once the page has been touched), so Back turns it round again.
   */
  function dockIn(_dir: number, push = true): void {
    if (docked || playing) return;
    if (!live) create();
    if (!live || !frame) return;
    // Where the picture is right now: the game itself if it's showing (following the finger), otherwise the picture.
    const shown = live.classList.contains('is-shown') && !live.classList.contains('is-hidden-slide');
    const from = (shown ? live : stage!).getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(stage!).borderTopLeftRadius) || 16;
    const now = stopDockMoves();
    docked = true;
    clearTimeout(idleTimer);
    // The card lets go of the finger: it eases back into place under the game.
    const held = card!.style.transform;
    card!.style.removeProperty('transform');
    live.style.removeProperty('transform');
    if (held) card!.animate([{ transform: held }, { transform: 'none' }], { duration: LIVE_OPEN_MS, easing: LIVE_EASE });
    const sink = sinkFrames(from);
    card!.classList.add('is-docked');
    body.classList.add('is-card-play');
    // The page holds still under the game: a drag anywhere is the game's, never a scroll.
    document.documentElement.classList.add('is-card-locked');
    dock.hidden = false;
    live.classList.add('is-docked');
    placeOnPicture();
    setHands(true);
    const box = pageBox(dockScreen);
    const start = onRect(from, box, radius);
    const opts = { duration: LIVE_OPEN_MS, easing: LIVE_EASE };
    dockMoves = [
      live.animate(
        now
          ? [
              { transform: now.transform, clipPath: now.clip },
              { transform: 'none', clipPath: 'inset(0px 0px round 0px)' },
            ]
          : [
              { transform: start.transform, clipPath: start.clip, offset: 0 },
              { clipPath: start.mid, offset: 0.45 },
              { transform: 'none', clipPath: 'inset(0px 0px round 0px)', offset: 1 },
            ],
        opts,
      ),
      // The black behind the game and the strip on top come in as it swells, the strip dropping in from above.
      dock.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LIVE_OPEN_MS * 0.6, easing: 'ease-out' }),
      dock.querySelector<HTMLElement>('.gp-dock-bar')!.animate(
        [
          { transform: 'translateY(-110%)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: LIVE_OPEN_MS, delay: LIVE_OPEN_MS * 0.25, easing: LIVE_EASE, fill: 'backwards' },
      ),
      ...sink.map(({ el, frames }) => el.animate(frames, { duration: LIVE_OPEN_MS * 0.8, easing: LIVE_EASE })),
    ];
    if (push) dockEntry.open();
    goInCard();
    dock.querySelector<HTMLButtonElement>('.gp-dock-close')?.focus({ preventScroll: true });
  }

  /**
   * Back to the card: the game shrinks back into its picture, as liquid as it came out, while the page rises again. Then
   * it stops counting, goes quiet, and DS mode is given back (after the move, so the game doesn't change its layout
   * while it shrinks).
   */
  function dockOut(): void {
    if (!docked || playing || !live) return;
    docked = false;
    goWhenReady = false;
    dockEntry.cancel();
    setHands(false);
    const now = stopDockMoves();
    const to = stage!.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(stage!).borderTopLeftRadius) || 16;
    const box = pageBox(dockScreen);
    const end = onRect(to, box, radius);
    const opts = { duration: LIVE_CLOSE_MS, easing: LIVE_EASE };
    const shrink = live.animate(
      now
        ? [
            { transform: now.transform, clipPath: now.clip },
            { transform: end.transform, clipPath: end.clip },
          ]
        : [
            { transform: 'none', clipPath: 'inset(0px 0px round 0px)', offset: 0 },
            { clipPath: end.mid, offset: 0.55 },
            { transform: end.transform, clipPath: end.clip, offset: 1 },
          ],
      { ...opts, fill: 'forwards' },
    );
    dockMoves = [
      shrink,
      dock.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, fill: 'forwards' }),
      dock.querySelector<HTMLElement>('.gp-dock-bar')!.animate([{ opacity: 1 }, { transform: 'translateY(-110%)', opacity: 0 }], {
        duration: LIVE_CLOSE_MS * 0.6,
        easing: 'ease-in',
        fill: 'forwards',
      }),
      ...sinkFrames(to).map(({ el, frames }) => el.animate([...frames].reverse(), opts)),
    ];
    // The page can scroll again straight away; the game sits back on the picture once it has shrunk onto it.
    document.documentElement.classList.remove('is-card-locked');
    body.classList.remove('is-card-play');
    card!.classList.remove('is-docked');
    const settle = () => {
      if (docked) return;
      for (const a of dockMoves) a.cancel();
      dockMoves = [];
      dock.hidden = true;
      live?.classList.remove('is-docked');
      placeOnPicture();
      sendDs(false, false);
      send('tag:stop');
    };
    shrink.finished.then(settle, () => {});
    play?.focus({ preventScroll: true });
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
    // From the card, DS mode stays on (the phone is upright) and the play page's controls come back. The game takes
    // the window as it does from the picture, so it drops the card's own look until it goes back in.
    if (docked) {
      sendDs(true, false);
      live.classList.remove('is-docked');
    }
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
    // Back into the card it came from, still playing there; otherwise back to the picture, quiet again.
    if (docked) {
      sendDs(true, true);
      live.classList.add('is-docked');
    } else send('tag:stop');
    setHands(docked);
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
    if (docked) return;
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
    else if (type === 'tag:preview-ready') {
      ready = true;
      if (goWhenReady) goInCard();
    }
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
    const dockState = (event.state as { tagDock?: unknown } | null)?.tagDock === true;
    // Back from the game in the card: the card again. Forward to it: the game in the card again.
    if (docked && !dockState) return dockOut();
    if (!docked && dockState) return dockIn(-1, false);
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
    if (event.persisted && docked) dockOut();
  });
  // Keep the game on the picture as the layout changes (rotation, window size, fonts, the gallery's thumbnails).
  const resized = new ResizeObserver(() => !playing && placeOnPicture());
  resized.observe(stage);
  resized.observe(dockScreen);
  addEventListener('resize', () => !playing && placeOnPicture());
  new MutationObserver(syncShown).observe(firstSlide, { attributes: true, attributeFilter: ['hidden'] });

  /* Start the game only once the visitor has settled on this page: the page has loaded, its move in has finished, and
     they've stayed a moment. Someone tapping quickly in and out never sets a game loading on the way through, which
     would slow every page after it. Leaving cancels a start that hasn't happened yet. */
  let startTimer = 0;
  const idle = (f: () => void) => (window.requestIdleCallback ?? ((g: () => void) => setTimeout(g, 300)))(f, { timeout: 1500 });
  const startSoon = () => {
    if (!auto) return;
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

  dock.querySelector('.gp-dock-close')!.addEventListener('click', () => {
    // The history entry the swipe added goes too; popstate turns the card round.
    if ((history.state as { tagDock?: unknown } | null)?.tagDock === true) history.back();
    else dockOut();
  });
  // Older iPhones scroll the page under overflow: hidden, so a drag on the card around the game is stopped here too.
  // (Drags inside the game go to the game's own page and never reach this one.)
  document.addEventListener(
    'touchmove',
    (event) => {
      if (docked && !playing && event.cancelable) event.preventDefault();
    },
    { passive: false },
  );
  wireSwipe(
    card,
    () => live,
    (dir) => dockIn(dir),
    () => playing || docked,
    dock.querySelector('.gp-dock-bar')!,
    () => docked && !playing,
    () => dock.querySelector<HTMLButtonElement>('.gp-dock-close')!.click(),
    // As soon as the finger is clearly swiping, the game is asked for DS mode, so it is already in it when it takes the
    // whole screen and pops out in its upright layout at once (in the wide picture it looks the same either way). A swipe
    // that stops short gives it back.
    (on) => {
      if (!docked && !playing && live && ready) sendDs(on, on);
    },
  );
  addSwipeHint(play);
}

/**
 * Where an element sits on the page as laid out, ignoring any moves playing on it or its parents (a card part way
 * through a swipe), so the game is placed where the element ends up rather than where it is at that moment.
 */
function pageBox(el: HTMLElement): { x: number; y: number; w: number; h: number } {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft + (e === el ? 0 : e.clientLeft);
    y += e.offsetTop + (e === el ? 0 : e.clientTop);
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** Phones only: a coarse pointer on a screen narrower than the two-column layout. */
const SWIPE_MEDIA = '(pointer: coarse) and (max-width: 859px)';
/** How far a finger must go sideways, in CSS pixels, to turn the card. */
const SWIPE_PX = 64;

/** The strip on top of the card while the game plays in it, and the screen the game sits on below it. */
function makeDock(name: string): HTMLDivElement {
  const dock = document.createElement('div');
  dock.className = 'gp-dock';
  dock.hidden = true;
  const bar = document.createElement('div');
  bar.className = 'gp-dock-bar';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'gp-dock-btn gp-dock-close';
  close.innerHTML = '<span aria-hidden="true">←</span> Card';
  close.setAttribute('aria-label', `Close ${name} and show its card`);
  const title = document.createElement('span');
  title.className = 'gp-dock-title';
  title.textContent = name;
  bar.append(close, title);
  // The game sits over this (it shows its own loading screen until it's up).
  const screen = document.createElement('div');
  screen.className = 'gp-dock-screen';
  dock.append(bar, screen);
  return dock;
}

/** A line under Play now, on phones, saying the card can be swiped. */
function addSwipeHint(play: HTMLElement): void {
  const hint = document.createElement('p');
  hint.className = 'gp-swipe-hint';
  hint.innerHTML = '<span aria-hidden="true">⇆</span> Or swipe this card to play right here';
  play.closest('.gp-actions')?.after(hint);
}

/**
 * A sideways swipe on the card (or on the game's picture, which sits over it) turns the card into the game. The card
 * follows the finger a little while it moves and springs back if the swipe stops short. Up and down still scroll the
 * page, and the screenshot strip still scrolls sideways. Once the game is in the card, a sideways swipe on the strip
 * above it turns it back.
 */
function wireSwipe(
  card: HTMLElement,
  live: () => HTMLElement | null,
  turn: (dir: number) => void,
  busy: () => boolean,
  bar: HTMLElement,
  docked: () => boolean,
  back: () => void,
  intent: (on: boolean) => void,
): void {
  const phone = matchMedia(SWIPE_MEDIA);
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  /** 'x' once the finger is clearly going sideways, 'y' once it's scrolling, null until it's clear. */
  let axis: 'x' | 'y' | null = null;
  let mode: 'turn' | 'back' | null = null;
  /** The game has been asked for DS mode for this swipe. */
  let asked = false;
  const giveBack = () => {
    if (asked) intent(false);
    asked = false;
  };
  const moving = () => [card, live()].filter((el): el is HTMLElement => !!el);
  const follow = (px: number) => {
    for (const el of moving()) el.style.transform = px ? `translateX(${px}px)` : '';
  };
  const springBack = () => {
    for (const el of moving()) {
      const from = el.style.transform;
      el.style.transform = '';
      if (from) el.animate([{ transform: from }, { transform: 'none' }], { duration: 260, easing: LIVE_EASE });
    }
  };
  document.addEventListener(
    'touchstart',
    (e) => {
      mode = null;
      if (!phone.matches || e.touches.length !== 1) return;
      const t = e.target as Element;
      if (docked()) {
        if (bar.contains(t)) mode = 'back';
      } else if (!busy() && (card.contains(t) || live()?.contains(t)) && !t.closest('.gp-thumbs, video, .gp-dock')) {
        mode = 'turn';
      }
      if (!mode) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      dx = 0;
      axis = null;
      asked = false;
    },
    { passive: true },
  );
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!mode || e.touches.length !== 1) return;
      dx = e.touches[0].clientX - x0;
      const dy = e.touches[0].clientY - y0;
      if (!axis && Math.hypot(dx, dy) > 10) axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (axis === 'x' && mode === 'turn') {
        if (!asked) intent((asked = true));
        follow(dx * 0.45);
      }
    },
    { passive: true },
  );
  const end = () => {
    if (!mode) return;
    const was = mode;
    mode = null;
    if (axis !== 'x') return follow(0);
    if (Math.abs(dx) < SWIPE_PX) {
      giveBack();
      return was === 'turn' ? springBack() : undefined;
    }
    asked = false;
    if (was === 'turn') turn(Math.sign(dx));
    else back();
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => {
    if (mode === 'turn') {
      springBack();
      giveBack();
    }
    mode = null;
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
