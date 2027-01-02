import { trackEvent, trackShares } from './analytics';
import { attachFeedback } from './feedback';
import { startCloudSaves } from './cloud-saves';
import { startPlayTime } from './play-time';
import { startAchievements } from './achievements';
import { createWriteGate } from './shared/write-gate.mjs';
import { el, loadGames, type Game } from './games';
import { bootPage } from './shared/page-boot.mjs';
import { offerOffline, withLocalCopy } from './offline';
import { lockPrice, unlockGame } from './paywall';
import { demoSrc, isSteamUrl, offerSteam, steamLink } from './steam';

/** Safari (incl. older iPadOS) only ships the prefixed Fullscreen API. */
interface WebkitDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
}
interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => void;
}

const doc = document as WebkitDocument;
const stage = document.getElementById('stage') as WebkitElement;
const title = document.getElementById('title') as HTMLHeadingElement;
const hud = document.getElementById('hud') as HTMLElement;
const fullscreenBtn = document.getElementById('fullscreen') as HTMLButtonElement;
const newTab = document.getElementById('new-tab') as HTMLAnchorElement;
const offlineBtn = document.getElementById('offline') as HTMLButtonElement;
const steamBtn = document.getElementById('steam') as HTMLAnchorElement;
const frameWrap = document.getElementById('frame-wrap') as HTMLDivElement;

/* ---------- Viewport tracking ----------
   Size the stage to the area the user can actually see (visualViewport tracks Safari's bars showing and hiding,
   rotation and full screen), and publish it to CSS on <html>:
     --vw / --vh               visible size in px
     --usable-w / --usable-h   visible size minus safe-area insets and the control pill's strip (what the game frame gets)
     --vmin                    1% of the smaller visible side, for sizing the overlay
   plus is-portrait / is-landscape and a size class from the usable area's shorter side:
     size-compact < 500px (phones)  <=  size-regular < 900px (tablets, laptops)  <=  size-wide.
   Until this runs (or without JS) the CSS falls back to 100vh / -webkit-fill-available / 100dvh. */
const root = document.documentElement;
const SIZE_CLASSES = [
  ['size-compact', 500],
  ['size-regular', 900],
  ['size-wide', Infinity],
] as const;

// env() can't be read from JS directly, so read it back off a hidden element padded by the insets.
const safeProbe = el('div', { class: 'safe-probe', 'aria-hidden': 'true' });
document.body.append(safeProbe);

let visible = { w: 0, h: 0 };
let measureQueued = 0;

function isEditingText(): boolean {
  const a = document.activeElement;
  return a instanceof HTMLTextAreaElement || (a instanceof HTMLInputElement && a.type !== 'radio');
}

function measure(): void {
  measureQueued = 0;
  const vv = window.visualViewport;
  // Undo pinch zoom so zooming in doesn't shrink the stage.
  const w = vv ? vv.width * vv.scale : window.innerWidth;
  const h = vv ? vv.height * vv.scale : window.innerHeight;
  // The on-screen keyboard for the feedback form shrinks the visual viewport; keep the game where it is.
  if (isEditingText() && Math.abs(w - visible.w) < 1 && h < visible.h) return;
  visible = { w, h };

  const cs = getComputedStyle(safeProbe);
  const inset = (side: 'Top' | 'Right' | 'Bottom' | 'Left') => parseFloat(cs[`padding${side}`]) || 0;
  const usableW = Math.max(0, w - inset('Left') - inset('Right'));
  const usableH = Math.max(0, h - inset('Top') - inset('Bottom'));
  const landscape = w > h;
  const shortSide = Math.min(usableW, usableH);
  const sizeClass = SIZE_CLASSES.find(([, below]) => shortSide < below)![0];

  const px = (n: number) => `${Math.round(n * 100) / 100}px`;
  root.style.setProperty('--vw', px(w));
  root.style.setProperty('--vh', px(h));
  root.style.setProperty('--usable-w', px(usableW));
  root.style.setProperty('--usable-h', px(usableH));
  root.style.setProperty('--vmin', px(Math.min(w, h) / 100));
  root.classList.toggle('is-landscape', landscape);
  root.classList.toggle('is-portrait', !landscape);
  for (const [name] of SIZE_CLASSES) root.classList.toggle(name, name === sizeClass);
  root.classList.add('has-vp');
  // The frame's area also leaves out the control pill's strip, so read it back once the classes above are applied.
  const area = frameWrap.getBoundingClientRect();
  if (area.width > 0 && area.height > 0) {
    root.style.setProperty('--usable-w', px(area.width));
    root.style.setProperty('--usable-h', px(area.height));
  }
  fitFrame(landscape);
}

function scheduleMeasure(): void {
  measureQueued ||= requestAnimationFrame(measure);
}

window.visualViewport?.addEventListener('resize', scheduleMeasure);
window.visualViewport?.addEventListener('scroll', scheduleMeasure);
window.addEventListener('resize', scheduleMeasure);
window.addEventListener('orientationchange', () => {
  scheduleMeasure();
  // iOS sometimes reports the pre-rotation size on the first frame after orientationchange.
  setTimeout(scheduleMeasure, 300);
});
document.addEventListener('fullscreenchange', scheduleMeasure);
document.addEventListener('webkitfullscreenchange', scheduleMeasure);

/* ---------- Fit-to-screen scaling ----------
   Below a game's minimum size the frame is rendered at a larger logical size and scaled down uniformly so the
   game still gets a layout it fits in (at the cost of smaller text). The logical size keeps the usable area's
   aspect ratio, so the scaled frame fills the screen; only sub-pixel rounding is letterboxed (centered, on black).
   At or above the minimum the frame is 1:1 and full-bleed. We never scale up: on large tablets and desktops the
   game just gets the whole screen and handles its own large layout. Browsers map pointer/touch input into a
   transformed iframe natively. */
const DEFAULT_MIN = { portrait: { w: 360, h: 600 }, landscape: { w: 640, h: 360 } };
let currentGame: Game | undefined;

function fitFrame(landscape: boolean): void {
  const frame = frameWrap.querySelector('iframe');
  const min = landscape
    ? { w: currentGame?.minWidthLandscape ?? DEFAULT_MIN.landscape.w, h: currentGame?.minHeightLandscape ?? DEFAULT_MIN.landscape.h }
    : { w: currentGame?.minWidth ?? DEFAULT_MIN.portrait.w, h: currentGame?.minHeight ?? DEFAULT_MIN.portrait.h };
  // Measure the wrapper itself: it is the usable area as laid out by CSS (stage minus safe-area insets).
  const { width: uw, height: uh } = frameWrap.getBoundingClientRect();
  // Played after a swipe on the game page, upright, the game is in its DS layout, made for phones of any width: never
  // scaled. (Still in the wide picture, mid swipe, it keeps the picture's scaling.)
  const fit = root.classList.contains('is-in-card') && uh > uw ? 1 : Math.min(1, uw / min.w, uh / min.h);

  if (!frame || fit >= 1 || uw <= 0 || uh <= 0) {
    frameWrap.classList.remove('is-scaled');
    stage.dataset.scale = '1';
    return;
  }
  const w = Math.max(min.w, Math.floor(uw / fit));
  const h = Math.max(min.h, Math.floor(uh / fit));
  const scale = Math.min(uw / w, uh / h);
  frameWrap.style.setProperty('--frame-w', `${w}px`);
  frameWrap.style.setProperty('--frame-h', `${h}px`);
  frameWrap.style.setProperty('--frame-x', `${(uw - w * scale) / 2}px`);
  frameWrap.style.setProperty('--frame-y', `${(uh - h * scale) / 2}px`);
  frameWrap.style.setProperty('--frame-scale', String(scale));
  frameWrap.classList.add('is-scaled');
  stage.dataset.scale = String(Math.round(scale * 10000) / 10000);
}

measure();

/* ---------- Fullscreen (hidden where unsupported, e.g. iPhone) ---------- */
const canFullscreen = Boolean(doc.fullscreenEnabled || (doc.webkitFullscreenEnabled && stage.webkitRequestFullscreen));

function isFullscreen(): boolean {
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (doc.fullscreenElement) await doc.exitFullscreen();
    else if (doc.webkitFullscreenElement) doc.webkitExitFullscreen?.();
    else if (doc.fullscreenEnabled) await stage.requestFullscreen({ navigationUI: 'hide' });
    else stage.webkitRequestFullscreen?.();
  } catch (err) {
    console.warn('Fullscreen request failed', err);
  }
  // Hand keyboard focus back to the game rather than leaving it on the button.
  stage.querySelector('iframe')?.focus();
}

function syncFullscreen(): void {
  const active = isFullscreen();
  fullscreenBtn.classList.toggle('is-active', active);
  fullscreenBtn.setAttribute('aria-label', active ? 'Exit full screen' : 'Full screen');
}

fullscreenBtn.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('webkitfullscreenchange', syncFullscreen);

/* ---------- Fade the overlay after a few seconds without pointer activity ---------- */
const IDLE_MS = 3000;
let idleTimer: number | undefined;

function wake(): void {
  hud.classList.remove('is-idle');
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => hud.classList.add('is-idle'), IDLE_MS);
}

document.addEventListener('pointermove', wake, { passive: true });
document.addEventListener('pointerdown', wake, { passive: true });
wake();

/* ---------- Analytics: play_clicked, game_session_ended, share_clicked ---------- */
let playStart = 0;

function startSession(game: Game): void {
  playStart = performance.now();
  trackEvent('play_clicked', { game_id: game.id, device: matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop' });
}

window.addEventListener('pagehide', () => {
  if (!currentGame || !playStart) return;
  trackEvent('game_session_ended', { game_id: currentGame.id, seconds_played: Math.round((performance.now() - playStart) / 1000) });
  playStart = 0;
});
// Back to this page from the back/forward cache: time the new visit from now.
window.addEventListener('pageshow', (event) => {
  if (event.persisted && currentGame) playStart = performance.now();
});

/* ---------- Live preview ----------
   A game page can show this page in a frame behind it while the visitor reads (?preview=1, see play.html and
   wireLivePreview in game-page.ts). Until the visitor presses Play there, the game loads and sits on its first screen
   with no controls and nothing counted. "tag:go" from the game page makes it a normal visit; "tag:stop" (they went back
   to the page) ends the visit and hides the controls again. The back button asks the game page to step back instead of
   leaving. */
const preview = (window as { __tagPreview?: boolean }).__tagPreview === true;
/** When this became a real visit: page start for a normal visit, the press of Play for a live preview. */
let liveAt: number | null = preview ? null : 0;
let pendingReady: (() => void) | null = null;
/** A live preview writes no save until Play is pressed (see shared/write-gate.mjs); a normal visit writes at once. */
const saveGate = createWriteGate(!preview);

function fromGamePage(event: MessageEvent): boolean {
  return preview && event.source === window.parent && event.origin === location.origin;
}

function goLive(game: Game): void {
  if (liveAt !== null) return;
  liveAt = performance.now();
  saveGate.open();
  // Starts the Google tag (perf.mjs) and Vercel analytics (analytics.ts) the first time; later times do nothing.
  window.dispatchEvent(new Event('tag:golive'));
  root.classList.remove('is-preview');
  const ready = pendingReady;
  pendingReady = null;
  ready?.();
  startSession(game);
  scheduleMeasure();
  wake();
  frameWrap.querySelector('iframe')?.focus();
}

function stopLive(): void {
  if (liveAt === null) return;
  liveAt = null;
  if (currentGame && playStart) {
    trackEvent('game_session_ended', { game_id: currentGame.id, seconds_played: Math.round((performance.now() - playStart) / 1000) });
  }
  playStart = 0;
  root.classList.add('is-preview');
}

function wirePreview(game: Game): void {
  /* DS mode in the card: on a phone the game page can play the game inside its card, held upright, and asks for the
     game's DS mode there ("tag:ds"). This page passes the ask on to the game, and again once the game says it is up,
     in case the game wasn't listening yet. Games without a DS mode ignore it. */
  const gameOrigin = new URL(game.playUrl).origin;
  let ds: boolean | null = null;
  const sendDs = () => {
    if (ds === null) return;
    frameWrap.querySelector('iframe')?.contentWindow?.postMessage({ type: 'tag:ds', game: game.id, v: 1, on: ds }, gameOrigin);
  };
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin === gameOrigin && event.source === frameWrap.querySelector('iframe')?.contentWindow) {
      const t = (event.data as { type?: unknown } | null)?.type;
      if (t === 'tag:ready' || t === 'tag:game-ready') sendDs();
      return;
    }
    if (!fromGamePage(event)) return;
    const data = event.data as { type?: unknown; on?: unknown } | null;
    const type = data?.type;
    if (type === 'tag:go') goLive(game);
    else if (type === 'tag:stop') stopLive();
    else if (type === 'tag:ds' && typeof data?.on === 'boolean') {
      ds = data.on;
      sendDs();
      // In the card, the card has its own buttons: the game gets the whole frame, as in the preview.
      root.classList.toggle('is-in-card', (data as { card?: unknown }).card === true);
      scheduleMeasure();
    }
  });
  hud.querySelector<HTMLAnchorElement>('a.hud-btn[href="/"]')?.addEventListener('click', (event) => {
    event.preventDefault();
    window.parent.postMessage({ type: 'tag:exit' }, location.origin);
  });
  // The game page may have sent "tag:go" before this module loaded (Play pressed very early): it asks again on load.
  window.parent.postMessage({ type: 'tag:preview-ready' }, location.origin);
}

/* ---------- Load the game ---------- */
function showMessage(heading: string, message: string): void {
  title.textContent = heading;
  title.classList.remove('visually-hidden');
  frameWrap.replaceChildren(el('div', { class: 'stage-msg' }, title, el('p', {}, message), el('a', { class: 'btn btn-primary', href: '/' }, 'Back to the arcade')));
}

/* ---------- Game ready timing ----------
   Each game tells this page when its first screen can be used ("tag:game-ready"). That becomes one analytics event, so
   real start times show up per game and per device. ms is the game's own time from its page start; total_ms is from
   this page's start (the number a player feels). warm is true when the game's code came from the cache. */
function watchGameReady(game: Game, frame: HTMLIFrameElement): void {
  const origin = new URL(game.playUrl).origin;
  let sent = false;
  window.addEventListener('message', (event: MessageEvent) => {
    if (sent || event.source !== frame.contentWindow || event.origin !== origin) return;
    const msg = event.data as { type?: unknown; game?: unknown; ms?: unknown; warm?: unknown } | null;
    if (!msg || msg.type !== 'tag:game-ready' || msg.game !== game.id) return;
    sent = true;
    // In a game page's preview, its first screen is up: the page can show it playing now.
    if (preview) window.parent.postMessage({ type: 'tag:preview-shown' }, location.origin);
    const report = () => {
      const ms = typeof msg.ms === 'number' && Number.isFinite(msg.ms) && msg.ms >= 0 ? Math.min(60000, Math.round(msg.ms / 10) * 10) : -1;
      trackEvent('game_ready', {
        game_id: game.id,
        ms,
        // For a live preview this is the wait after pressing Play, which is 0 when the game was ready first.
        total_ms: Math.min(60000, Math.round((performance.now() - (liveAt ?? 0)) / 10) * 10),
        warm: msg.warm === true,
        preloaded: preview,
        device: matchMedia('(pointer: coarse)').matches ? 'mobile' : 'desktop',
      });
      // The game has its line to itself until now; the Google tag can load.
      (window as { __tagLoadGtag?: () => void }).__tagLoadGtag?.();
    };
    if (liveAt === null) pendingReady = report;
    else report();
  });
}

/** Messages that arrived from the early frame before this module was listening are handed to the listeners now. */
function replayEarlyMessages(): void {
  const early = (window as { __tagEarly?: MessageEvent[] }).__tagEarly;
  (window as { __tagEarly?: MessageEvent[] }).__tagEarly = undefined;
  for (const e of early ?? []) window.dispatchEvent(new MessageEvent('message', { data: e.data, origin: e.origin, source: e.source }));
}

const params = new URLSearchParams(location.search);
const id = params.get('id');

/** The game's address for the frame. A game with a daily challenge gets ?daily=1 (and nothing else) from a link that carries it. */
function frameSrc(game: Game): string {
  // A Steam game plays its demo here (src/steam.ts).
  const base = steamLink(game) ? demoSrc(game.playUrl.split('#')[0]) : game.playUrl.split('#')[0];
  if (!game.daily || params.get('daily') !== '1') return base;
  const url = new URL(base);
  url.searchParams.set('daily', '1');
  return url.href;
}

/** One entry of the id -> game map play.html has built in (vite.config.ts writes it from the same list as games.json). */
interface BakedGame {
  u?: unknown;
  n?: unknown;
  d?: unknown;
  m?: unknown;
  c?: unknown;
  s?: unknown;
  v?: unknown;
  o?: unknown;
  p?: unknown;
  w?: unknown;
  h?: unknown;
  lw?: unknown;
  lh?: unknown;
  sd?: unknown;
}

/** The game from play.html's built-in map, for when games.json can't be fetched. Undefined when the id isn't there. */
function bakedGame(gameId: string | null): Game | undefined {
  const map = (window as { __tagGameMap?: Record<string, BakedGame> }).__tagGameMap;
  if (!gameId || !map || !Object.prototype.hasOwnProperty.call(map, gameId)) return undefined;
  const g = map[gameId];
  if (typeof g?.u !== 'string' || !g.u.startsWith('https://')) return undefined;
  const size = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 200 && v <= 4000 ? Math.round(v) : undefined);
  const on = (v: unknown) => (v === 1 ? true : undefined);
  return {
    id: gameId,
    name: typeof g.n === 'string' && g.n.trim() ? g.n : 'Game',
    description: '',
    playUrl: g.u,
    thumbnail: '',
    status: 'live',
    daily: on(g.d),
    moveCode: on(g.m),
    cloudSave: on(g.s),
    deviceCopy: on(g.v),
    online: on(g.o),
    priceCents: typeof g.p === 'number' && Number.isInteger(g.p) && g.p >= 50 && g.p <= 9999 ? g.p : undefined,
    steamUrl: isSteamUrl(g.sd) ? g.sd : undefined,
    minWidth: size(g.w),
    minHeight: size(g.h),
    minWidthLandscape: size(g.lw),
    minHeightLandscape: size(g.lh),
  };
}

/** The list from games.json, or, if it still can't be fetched after retries, this game from the built-in map. */
async function findGame(): Promise<Game | undefined> {
  try {
    return (await loadGames()).find((g) => g.id === id);
  } catch (err) {
    const baked = bakedGame(id);
    if (!baked) throw err;
    console.warn('games.json could not be fetched; playing from the list built into this page.', err);
    return baked;
  }
}

async function loadGame(): Promise<void> {
  let game = await findGame();
  if (!game) {
    showMessage('Game not found', "We couldn't find that game. It may have moved.");
  } else if (game.external) {
    // Submitted games run on their own site. Send the visitor there instead of framing it.
    location.replace(game.playUrl);
  } else {
    document.title = `${game.name}: TrueAIGaming`;
    title.textContent = game.name;
    currentGame = game;
    // A paid game (src/paywall.ts) keeps its own address off this page, and waits here until the player owns it.
    const locked = lockPrice(game) > 0;
    newTab.href = locked ? '/' : frameSrc(game);
    offerSteam(game, steamBtn, stage);
    newTab.hidden = locked;
    fullscreenBtn.hidden = !canFullscreen;
    if (locked) {
      // The game page never previews a paid game, so a preview frame has nothing to show.
      if (preview) return;
      // play.html leaves a paid game's frame alone; this only matters for a page built before the game was paid.
      (window as { __tagEarlyFrame?: HTMLIFrameElement }).__tagEarlyFrame?.remove();
      await unlockGame(game, frameWrap);
      // Bought: it plays from this site's copy, which the player can keep on the device to play offline.
      game = withLocalCopy(game);
      currentGame = game;
      offerOffline(game, offlineBtn, stage);
    }
    // A move link's save (taken off this page's address in play.html) goes only to the game that reads it, inside
    // the frame's #fragment, which is never sent to a server.
    const move = (window as { __tagMove?: unknown }).__tagMove;
    const moveHash = game.moveCode && typeof move === 'string' && /^#move=[A-Za-z0-9_-]+$/.test(move) ? move : '';
    // play.html starts the frame itself, before this module and games.json load. Reuse it when it is the right game;
    // re-adding it would reload the game.
    const early = (window as { __tagEarlyFrame?: HTMLIFrameElement }).__tagEarlyFrame;
    const wanted = frameSrc(game) + moveHash;
    const frame =
      early && early.isConnected && early.src === new URL(wanted, location.href).href
        ? early
        : el('iframe', {
            class: 'game-frame',
            src: wanted,
            allow: 'fullscreen; autoplay; gamepad; clipboard-write; accelerometer; gyroscope; screen-wake-lock; web-share; xr-spatial-tracking',
            allowfullscreen: '',
            referrerpolicy: 'strict-origin-when-cross-origin',
          });
    frame.title = game.name;
    // Listen before the game loads, so its first message is heard.
    startCloudSaves(game, frame, saveGate);
    const isLive = () => liveAt !== null;
    const achievements = startAchievements(game, frame, stage, isLive);
    startPlayTime(game, isLive, (seconds) => achievements.played(seconds));
    watchGameReady(game, frame);
    if (frame !== early) frameWrap.replaceChildren(frame);
    replayEarlyMessages();
    measure();
    if (preview) wirePreview(game);
    else startSession(game);
  }
}

bootPage({
  bind: [
    () =>
      attachFeedback(document.getElementById('feedback') as HTMLButtonElement, {
        mount: stage,
        currentGame: () => currentGame?.id,
      }),
    () => trackShares(() => currentGame?.id),
  ],
  start: loadGame,
  onError(err) {
    console.error(err);
    // A game that is already playing stays: replacing it with a notice would throw away the player's game.
    if (currentGame || frameWrap.querySelector('iframe.game-frame')) return;
    showMessage('Something broke', 'Could not load the game list. Please refresh.');
  },
});
