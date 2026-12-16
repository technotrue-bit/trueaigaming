// Entry for the generated /games/<id>/ pages (see scripts/seo.mjs). The page itself is static HTML.
import { trackShares } from './analytics';
import './style.css';
import './game-page.css';
import { attachFeedback } from './feedback';
import { bootPage } from './shared/page-boot.mjs';
import { DEMO_GAME, demoHref, openOwned, paywallDemo, showLocked } from './paywall';
import { showDemo, steamLink } from './steam';
import { createDockEntry } from './shared/dock-entry.mjs';
import { createVelocity, frames, settleTarget, spring } from './shared/swipe-motion.mjs';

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
/**
 * Swiping between the card and the game on a phone: once the finger lets go, the game carries on at the finger's own
 * speed and settles on a spring (src/shared/swipe-motion.mjs). Onto the whole screen it's quick and stops dead at the
 * screen's edges; back into its picture it lands with a little give, like a drop settling.
 */
const POP_OPEN = { response: 0.4, damping: 1 };
const POP_CLOSE = { response: 0.36, damping: 0.8 };

function canRunLivePreview(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (nav.connection?.saveData) return false;
  if (/^(slow-2g|2g|3g)$/.test(nav.connection?.effectiveType ?? '')) return false;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 4) return false;
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A paid game's page shows it grayed out with Buy now, and as normal once the visitor owns it. The built page carries
 * the lock when the paywall is on; a preview's test view (?paywall=demo or owned) adds it here for Flag Pop.
 */
function wireLock(): void {
  const card = document.querySelector<HTMLElement>('.gp-game');
  const play = document.querySelector<HTMLAnchorElement>('a.gp-play');
  if (!card || !play) return;
  // Preview test view of a Steam game: a free demo with a Steam button (built pages for Steam games already show it).
  const steam = steamLink({ id: card.dataset.game ?? '' });
  if (steam && !card.hasAttribute('data-demo')) {
    play.href = demoHref(play.getAttribute('href') ?? '/');
    showDemo(card, document.getElementById('gp-slide-0'), play, steam);
    for (const link of document.querySelectorAll<HTMLAnchorElement>('.gp-links a[target="_blank"]')) {
      if (link.textContent?.includes('new tab')) link.remove();
    }
    // The facts read as the built page's do: Free demo, and the full game on Steam.
    const free = [...document.querySelectorAll<HTMLLIElement>('.gp-facts li')].find((li) => li.textContent === 'Free');
    if (free) {
      free.textContent = 'Free demo';
      const steamFact = document.createElement('li');
      steamFact.textContent = 'Full game on Steam';
      free.after(steamFact);
    }
  }
  if (!steam && paywallDemo() && card.dataset.game === DEMO_GAME && !card.hasAttribute('data-lock')) {
    play.setAttribute('data-paid', '');
    play.href = demoHref(play.getAttribute('href') ?? '/');
    showLocked(card, document.getElementById('gp-slide-0'), [play], 499);
    for (const link of document.querySelectorAll<HTMLAnchorElement>('.gp-links a[target="_blank"]')) {
      if (link.textContent?.includes('new tab')) link.remove();
    }
  }
  void openOwned();
}

function wireLivePreview(): void {
  const play = document.querySelector<HTMLAnchorElement>('a.gp-play');
  const stage = document.querySelector<HTMLElement>('.gp-stage');
  const firstSlide = document.getElementById('gp-slide-0');
  const href = play?.getAttribute('href') ?? '';
  const card = document.querySelector<HTMLElement>('.gp-game');
  if (!play || !stage || !firstSlide || !card || !href.startsWith('/play.html?')) return;
  // A paid game opens only on the play page, behind its lock (src/paywall.ts): no game in the picture.
  if (play.hasAttribute('data-paid')) return;
  /** Load the game in the picture by itself. Off, the game still loads when the visitor swipes the card to play in it. */
  const auto = canRunLivePreview();
  const body = document.body;
  const dock = makeDock(document.querySelector('.gp-title')?.textContent ?? 'the game');
  const dockScreen = dock.querySelector<HTMLElement>('.gp-dock-screen')!;
  // On the page itself, not in the card: it covers the whole screen, and nothing around it may move or clip it.
  body.append(dock);
  /** Swiped on a phone: the game plays on the whole screen, over the page, with a slim strip to go back to the card. */
  let docked = false;
  /** The game is out of its picture: on the whole screen, or being swiped (or settling) between there and the card. */
  let lifted = false;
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
  /** Where the game sits on the page: the whole screen while it's out of its picture, otherwise the first big picture. */
  const anchor = () => (lifted ? dockScreen : stage);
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
    if (playing || lifted || !live) return;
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
      if (!playing && !lifted && ready) enter();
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

  /* ---------- Swiping between the card and the game (phones) ----------
     One number, pop, says where the game is: 0 sits in its picture on the card, 1 plays on the whole screen. Everything
     on screen is drawn from it (popStyles): the game swelling out of the picture, the card leaning the way it's swiped,
     the page sinking back, and the black behind the game and the ← Card strip coming in. While a finger swipes, pop
     follows it 1:1, so the game grows under the finger. When the finger lets go, a spring carries pop on from the
     finger's own speed to whichever end the swipe was heading for (a flick goes even if it's short; a slow drag let go
     early comes back), played by the browser's compositor as keyframes so a busy game can't stutter it. A finger that
     touches down while the game is still moving catches it where it is. */
  let pop = 0;
  /** The way the card leans while it moves: the way the swipe that lifted the game went. */
  let lean = 1;
  let geo: PopGeometry | null = null;
  let settling: { anims: Animation[]; s: ReturnType<typeof spring>; to: 0 | 1 } | null = null;
  const bar = dock.querySelector<HTMLElement>('.gp-dock-bar')!;

  /** Where the picture is, laid out, and the page that sinks behind it. Only measured while nothing has moved it. */
  function measurePop(): PopGeometry {
    const r = stage!.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const page = pageEls();
    for (const el of page) {
      const b = el.getBoundingClientRect();
      // Each part of the page sinks toward the picture, so the page seems to fall away behind the game coming out of it.
      el.style.transformOrigin = `${cx - b.left}px ${cy - b.top}px`;
      el.style.willChange = 'transform, opacity';
    }
    card!.style.willChange = 'transform';
    live!.style.willChange = 'transform';
    return {
      cx,
      cy,
      w: r.width,
      h: r.height,
      box: pageBox(dockScreen),
      radius: parseFloat(getComputedStyle(stage!).borderTopLeftRadius) || 16,
      page,
      span: Math.min(300, Math.max(160, innerWidth * 0.55)),
    };
  }

  /**
   * Everything at a given pop. The game is laid out once on the whole screen and only moved, scaled and cut (so the
   * phone's graphics chip does the work and the game never has to lay itself out again mid-move): at 0 it is shrunk
   * until it just covers the picture and cut to the picture's shape and rounded corners; at 1 it is the whole screen.
   * Partway, its corners swell round, like a drop spreading, before they flatten into the screen's edges.
   */
  function popStyles(p: number, g: PopGeometry) {
    const q = Math.min(1, Math.max(0, p));
    const px = (n: number) => `${Math.round(n * 100) / 100}px`;
    const sink = 1 - 0.08 * q;
    // The card leans the way it's swiped at first, and is back in place once the game has the screen. Not clamped, so
    // the little give as the game lands back in its picture shows as the card settling.
    const leanPx = lean * 0.4 * g.span * p * (1 - p);
    const cx = g.cx + leanPx * sink;
    const w = g.w * sink;
    const h = g.h * sink;
    const { box } = g;
    const s = Math.max(w / box.w, h / box.h) || 1;
    const tx = cx - (s * box.w) / 2 - box.x;
    const ty = g.cy - (s * box.h) / 2 - box.y;
    const side = Math.max(0, box.w / 2 - w / (2 * s));
    const top = Math.max(0, box.h / 2 - h / (2 * s));
    const k = s + (1 - s) * q;
    const round = (g.radius * (1 - q) + Math.min(box.w, box.h) * 0.08 * Math.sin(Math.PI * q)) / k;
    const strip = Math.min(1, Math.max(0, (q - 0.3) / 0.7));
    return {
      live: { transform: `translate(${px(tx * (1 - q))}, ${px(ty * (1 - q))}) scale(${Math.round(k * 10000) / 10000})`, clipPath: `inset(${px(top * (1 - q))} ${px(side * (1 - q))} round ${px(round)})` },
      card: { transform: `translateX(${px(leanPx)})` },
      page: { transform: `scale(${Math.round(sink * 10000) / 10000})`, opacity: String(Math.round((1 - 0.75 * q) * 1000) / 1000) },
      dock: { opacity: String(Math.round(Math.min(1, q / 0.6) * 1000) / 1000) },
      bar: { transform: `translateY(${Math.round(-110 * (1 - strip))}%)`, opacity: String(Math.round(strip * 1000) / 1000) },
    };
  }

  /** Draw pop as it is (while a finger moves it). */
  function renderPop(p: number): void {
    pop = p;
    if (!geo || !live) return;
    const st = popStyles(p, geo);
    Object.assign(live.style, st.live);
    Object.assign(card!.style, st.card);
    for (const el of geo.page) Object.assign(el.style, st.page);
    Object.assign(dock.style, st.dock);
    Object.assign(bar.style, st.bar);
  }

  /** Take every move off, leaving each part where its classes put it. */
  function clearPop(): void {
    for (const el of [live, card, bar, dock, ...(geo?.page ?? [])]) {
      if (!el) continue;
      for (const prop of ['transform', 'clip-path', 'opacity', 'transform-origin', 'will-change']) el.style.removeProperty(prop);
    }
  }

  /** Stop the settle that's playing, if any, and hold everything where it got to. Returns its speed there. */
  function catchPop(): { v: number; to: 0 | 1 } | null {
    if (!settling) return null;
    const { anims, s, to } = settling;
    settling = null;
    const t = Number(anims[0].currentTime ?? 0) / 1000;
    renderPop(s.at(t));
    for (const a of anims) a.cancel();
    return { v: s.speedAt(t), to };
  }

  /** Settle on 0 or 1 from where pop is now, starting at `velocity` (pop per second). */
  function settle(to: 0 | 1, velocity: number): void {
    catchPop();
    if (!geo || !live) return landPop(to);
    const s = spring({ from: pop, to, velocity, ...(to ? POP_OPEN : POP_CLOSE) });
    if (s.duration === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return landPop(to);
    const g = geo;
    const steps = frames(s).map(({ offset, value }) => ({ offset, st: popStyles(value, g) }));
    const opts: KeyframeAnimationOptions = { duration: s.duration * 1000, easing: 'linear', fill: 'forwards' };
    const run = (el: HTMLElement, part: 'live' | 'card' | 'page' | 'dock' | 'bar') =>
      el.animate(
        steps.map(({ offset, st }): Keyframe => ({ offset, ...st[part] })),
        opts,
      );
    const anims = [run(live, 'live'), run(card!, 'card'), run(dock, 'dock'), run(bar, 'bar'), ...g.page.map((el) => run(el, 'page'))];
    settling = { anims, s, to };
    anims[0].finished.then(
      () => settling?.anims === anims && landPop(to),
      () => {},
    );
  }

  /**
   * At rest on 0 or 1: the moves come off. At 1 the game has the whole screen with nothing cut off (Chrome passes no taps
   * to a game cut by rounded corners), and the page behind, hidden by the black, goes back to how it was (it's measured
   * again before it next moves). At 0 the game goes back into its picture.
   */
  function landPop(to: 0 | 1): void {
    const anims = settling?.anims ?? [];
    settling = null;
    pop = to;
    clearPop();
    for (const a of anims) a.cancel();
    if (to === 1) {
      // The floating Feedback button would sit on the game's buttons: it goes once the game has the screen.
      if (docked) body.classList.add('is-card-play');
      return;
    }
    if (!lifted) return;
    lifted = false;
    geo = null;
    dock.hidden = true;
    live?.classList.remove('is-docked');
    document.documentElement.classList.remove('is-card-locked');
    placeOnPicture();
    // DS mode is given back once the game is back in its picture, so it doesn't change its layout while it shrinks.
    sendDs(false, false);
    send('tag:stop');
    if (!playing) idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  /**
   * Take the game out of its picture to move it: it is laid out on the whole screen at once (the page held still under
   * it) and drawn back down onto the picture, so nothing shows yet. Loads the game first if it isn't loaded.
   */
  function lift(): boolean {
    if (lifted) return true;
    if (!live) create();
    if (!live || !frame) return false;
    lifted = true;
    clearTimeout(idleTimer);
    dock.style.opacity = '0';
    dock.hidden = false;
    // The page holds still under the game: a drag anywhere is the swipe's (or the game's), never a scroll.
    document.documentElement.classList.add('is-card-locked');
    live.classList.add('is-docked');
    placeOnPicture();
    geo = measurePop();
    renderPop(0);
    return true;
  }

  /** The game is the visitor's now: it starts for real (a visit is counted, saves are written) in DS mode. */
  function commitDock(push: boolean): void {
    if (docked) return;
    docked = true;
    clearTimeout(idleTimer);
    dock.classList.add('is-open');
    card!.classList.add('is-docked');
    setHands(true);
    if (push) dockEntry.open();
    goInCard();
    dock.querySelector<HTMLButtonElement>('.gp-dock-close')?.focus({ preventScroll: true });
  }

  /** Back to the card: the game stops answering at once; it stops counting once it's back in its picture. */
  function uncommitDock(): void {
    if (!docked) return;
    docked = false;
    goWhenReady = false;
    dockEntry.cancel();
    setHands(false);
    dock.classList.remove('is-open');
    body.classList.remove('is-card-play');
    card!.classList.remove('is-docked');
    play?.focus({ preventScroll: true });
  }

  /** A swipe let go: to the whole screen (adding a history entry, so Back turns it round) or back to the card. */
  function release(to: 0 | 1, velocity: number): void {
    if (to === 1) commitDock(true);
    else if (docked) {
      uncommitDock();
      // The entry the swipe in added goes too; popstate finds the card already on its way.
      if ((history.state as { tagDock?: unknown } | null)?.tagDock === true) history.back();
    }
    settle(to, velocity);
  }

  /**
   * Forward to the game on the whole screen (no swipe): it pops out of its picture. instant: the browser has already
   * shown the change with its own move (a back or forward swipe), so it is simply there.
   */
  function dockIn(instant = false): void {
    if (docked || playing) return;
    const caught = catchPop();
    if (!lift()) return;
    commitDock(false);
    if (instant) landPop(1);
    else settle(1, caught?.v ?? 0);
  }

  /** ← Card, or Back: the game shrinks back into its picture, as liquid as it came out, while the page rises again. */
  function dockOut(instant = false): void {
    if (!docked || playing || !live) return;
    const caught = catchPop();
    uncommitDock();
    if (!caught && geo) geo = measurePop();
    if (instant) landPop(0);
    else settle(0, caught?.v ?? 0);
  }

  /** Jump to the end of a settle that's playing (something else needs the game now). */
  function landNow(): void {
    if (settling) landPop(settling.to);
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

  /** instant: the browser has already animated the change (a back swipe), so the game is simply back in its picture. */
  function leave(instant = false): void {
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
    if (instant) for (const a of moves) a.finish();
    if (docked) return;
    play?.focus({ preventScroll: true });
    idleTimer = window.setTimeout(drop, LIVE_IDLE_MS);
  }

  play.addEventListener('click', (event) => {
    if (!live || !ready || docked || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Still settling back into its picture from a swipe: it lands there now, and opens from there.
    landNow();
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
    // A back or forward swipe the browser has already animated (Safari's edge swipe, Android's back gesture): the page
    // lands where it's going without a second move of its own on top.
    const instant = (event as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true;
    if (playing) {
      leave(instant);
      return;
    }
    const dockState = (event.state as { tagDock?: unknown } | null)?.tagDock === true;
    // Back from the game in the card: the card again. Forward to it: the game in the card again.
    if (docked && !dockState) return dockOut(instant);
    if (!docked && dockState) return dockIn(instant);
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
    else if (event.persisted) landNow();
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
  /**
   * A sideways swipe on the card (or on the game's picture, which sits over it) pulls the game out of its picture under
   * the finger; once the game has the screen, a sideways swipe on the strip above it pushes it back in. Up and down
   * still scroll the page, and the screenshot strip still scrolls sideways. Phones only.
   */
  function wireSwipe(): void {
    const phone = matchMedia(SWIPE_MEDIA);
    const speed = createVelocity();
    /** The finger, while it's down on the card or the strip. */
    let finger: {
      x0: number;
      y0: number;
      /** 'x' once it's clearly going sideways (a swipe), 'y' once it's scrolling, null until it's clear. */
      axis: 'x' | 'y' | null;
      /** Pulling the game out (from the card) rather than pushing it back (from the strip). */
      out: boolean;
      /** pop, and the finger's x, when the swipe began; and which way along x makes pop bigger. */
      from: number;
      at: number;
      way: number;
      /** A settle the finger caught by touching down: where it was going. */
      caught: { v: number; to: 0 | 1 } | null;
    } | null = null;

    document.addEventListener(
      'touchstart',
      (e) => {
        finger = null;
        if (!phone.matches || e.touches.length !== 1 || playing) return;
        const t = e.target as Element;
        const onCard = (card!.contains(t) || !!live?.contains(t)) && !t.closest('.gp-thumbs, video, .gp-dock');
        // Once the game has the screen, the strip above it (or any black around it while it's still popping out: the
        // strip may not have dropped in yet) pushes it back. Touches on the game itself are the game's.
        if (docked ? !dock.contains(t) : !onCard) return;
        const { clientX: x, clientY: y } = e.touches[0];
        // Touching the game while it's still moving catches it there, under the finger.
        finger = { x0: x, y0: y, axis: null, out: !docked, from: pop, at: x, way: 1, caught: catchPop() };
        speed.reset();
        speed.add(x, e.timeStamp);
      },
      { passive: true },
    );

    /** The finger has gone far enough sideways to be a swipe: start moving pop with it from here. */
    function begin(f: NonNullable<typeof finger>, x: number, dx: number): boolean {
      if (f.out && !lifted) {
        if (!lift()) return false;
        // The game is asked for DS mode at once, so it is already in its upright layout as it grows.
        if (ready) sendDs(true, true);
      } else if (!f.caught && geo) {
        // From rest on the whole screen: the page behind comes back into play (Feedback button and all) to be measured.
        body.classList.remove('is-card-play');
        geo = measurePop();
      }
      const sign = Math.sign(dx) || 1;
      if (!f.caught) lean = sign;
      f.from = pop;
      f.at = x;
      f.way = f.out ? sign : -sign;
      return true;
    }

    document.addEventListener(
      'touchmove',
      (e) => {
        const f = finger;
        if (f && e.touches.length === 1) {
          const { clientX: x, clientY: y } = e.touches[0];
          speed.add(x, e.timeStamp);
          const dx = x - f.x0;
          const dy = y - f.y0;
          if (!f.axis && Math.hypot(dx, dy) > 10) {
            f.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
            if (f.axis === 'x' && !begin(f, x, dx)) finger = null;
            else if (f.axis === 'y') {
              // A scroll, not a swipe: whatever the finger caught carries on.
              if (f.caught) settle(f.caught.to, 0);
              finger = null;
            }
          }
          if (finger && f.axis === 'x' && geo) renderPop(Math.min(1, Math.max(0, f.from + (f.way * (x - f.at)) / geo.span)));
        }
        // While the game is out of its picture the page holds still: a drag is the swipe's, never a scroll (older
        // iPhones scroll under overflow: hidden). Drags inside the game go to the game's own page and never reach here.
        if (lifted && !playing && e.cancelable) e.preventDefault();
      },
      { passive: false },
    );

    document.addEventListener(
      'touchend',
      (e) => {
        const f = finger;
        finger = null;
        if (!f) return;
        if (f.axis !== 'x' || !geo) {
          // A tap: a caught settle carries on (a tap on ← Card then turns it round).
          if (f.caught) settle(f.caught.to, 0);
          return;
        }
        // How the finger let go decides: a flick goes the way it was flicked even if short, a slow drag let go early
        // comes back. The spring starts at the finger's own speed, so the game never jumps or stalls as it lets go.
        const up = e.changedTouches[0];
        if (up) speed.add(up.clientX, e.timeStamp);
        const v = (f.way * speed.speed(e.timeStamp)) / geo.span;
        release(settleTarget(pop, v, Math.abs(pop - f.from)), v);
      },
      { passive: true },
    );
    document.addEventListener('touchcancel', () => {
      const f = finger;
      finger = null;
      if (!f) return;
      if (f.axis === 'x') release(docked ? 1 : 0, 0);
      else if (f.caught) settle(f.caught.to, 0);
    });
  }
  wireSwipe();
  addSwipeHint(play);
}

/** Where the picture is on the screen as laid out, and what moves when the game comes out of it (wireLivePreview). */
interface PopGeometry {
  /** The picture's centre and size, in viewport coordinates. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** The screen the game plays on (the dock's), in viewport coordinates. */
  box: { x: number; y: number; w: number; h: number };
  /** The picture's corner radius. */
  radius: number;
  /** The page behind the game, which sinks back as the game comes out. */
  page: HTMLElement[];
  /** How far a finger goes sideways, in CSS pixels, to bring the game all the way out (or back in). */
  span: number;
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

bootPage({
  bind: [
    () =>
      attachFeedback(document.getElementById('feedback') as HTMLButtonElement, {
        currentGame: () => document.body.dataset.game,
      }),
    () => trackShares(() => document.body.dataset.game),
    wireMenus,
    wireLock,
    wireLivePreview,
  ],
  setup: wireGallery,
  onError() {
    // Feedback, share tracking, the gallery, the menus and the live preview must not blank a static game page.
  },
});
