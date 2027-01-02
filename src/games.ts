import './style.css';
import { isBlobThumbnailUrl } from './shared/submission-rules.mjs';

export interface Game {
  id: string;
  name: string;
  description: string;
  playUrl: string;
  thumbnail: string;
  /** Smaller WebP copy of a local thumbnail, set at build time when one exists. */
  thumbnailWebp?: string;
  /** srcset of the smaller WebP copies, set at build time (scripts/perf.mjs). */
  thumbnailSrcset?: string;
  status: string;
  repo?: string;
  /** Submitted game hosted elsewhere: Play goes to playUrl in a new tab, never /play.html. */
  external?: boolean;
  /** Shown behind the card's info button. Cards without it get no button. */
  howItWasMade?: string;
  minPlayers?: number;
  maxPlayers?: number;
  /** Smallest viewport (CSS px) the game's portrait layout fits. Below it the play page scales the frame down. */
  minWidth?: number;
  minHeight?: number;
  /** Same, for landscape. */
  minWidthLandscape?: number;
  minHeightLandscape?: number;
  /** The game can keep its save in a signed-in player's account (it speaks the tag:ready / tag:load / tag:save messages). */
  cloudSave?: boolean;
  /** The game reads a "Move to a new phone" link (#move=...); the play page passes the link's fragment on to it. */
  moveCode?: boolean;
  /**
   * The play page keeps a copy of the game's save in this site's storage on the device (it speaks tag:hello /
   * tag:mirror / tag:put), with no account. Games with cloudSave get the copy too.
   */
  deviceCopy?: boolean;
  /**
   * The game has live online matches (Flag Catch). Signed in, the play page hands it a match ticket (tag:online) that
   * names the player by their username, so other players see only real usernames.
   */
  online?: boolean;
  /** The game has a daily challenge of its own; its card gets a small "Daily challenge" chip. */
  daily?: boolean;
  /**
   * Price in US cents when the game is sold on the site (src/paywall.ts). Must match server/paid-games.mjs. It only
   * locks the game when the build sets VITE_PAYWALL_ENABLED.
   */
  priceCents?: number;
  /**
   * The game's Steam store page (store.steampowered.com/app/...). The game is sold on Steam, so here it plays as a free
   * demo with a link to Steam (src/steam.ts), and is never sold on the site itself.
   */
  steamUrl?: string;
}

/** Min-size hints must be sane CSS pixel sizes; anything else is ignored so the play page defaults apply. */
function minSize(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 200 && value <= 4000 ? Math.round(value) : undefined;
}

/** A sane price for a game on this site, in cents. Games hosted elsewhere are never sold here. */
function priceCents(value: unknown, external: unknown): number | undefined {
  return external !== true && typeof value === 'number' && Number.isInteger(value) && value >= 50 && value <= 9999 ? value : undefined;
}

/**
 * A Steam store page for a game: https://store.steampowered.com/app/<number>/..., nothing else. Same rule as
 * src/shared/steam-url.mjs, which the build uses (scripts/paywall.test.mjs checks the two agree).
 */
export function isSteamUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'store.steampowered.com' && !url.username && !url.password && !url.port && /^\/app\/\d+(\/|$)/.test(url.pathname);
  } catch {
    return false;
  }
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** Only allow https URLs so games.json can't inject javascript:/data: links. */
function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Same-origin paths only. */
function safeLocalPath(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

/** Same-origin path, or an https Vercel Blob URL without credentials, for submitted games (the CSP img-src must allow that host). */
function safeThumbnail(value: unknown): string | null {
  if (typeof value === 'string' && isBlobThumbnailUrl(value)) {
    const url = new URL(value);
    if (!url.username && !url.password) return url.href;
  }
  return safeLocalPath(value);
}

/** A srcset of same-origin /thumbs/ paths only: `/thumbs/a-480.webp 480w, /thumbs/a.webp 1280w`. */
function safeSrcset(value: unknown): string | undefined {
  return typeof value === 'string' && /^\/thumbs\/[\w./-]+ \d{2,4}w(, \/thumbs\/[\w./-]+ \d{2,4}w)*$/.test(value) ? value : undefined;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function parseGame(raw: unknown): Game | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const playUrl = safeHttpsUrl(r.playUrl);
  const thumbnail = safeThumbnail(r.thumbnail);
  if (!isNonEmptyString(r.id) || !isNonEmptyString(r.name) || !playUrl || !thumbnail) return null;
  return {
    id: r.id,
    name: r.name,
    description: typeof r.description === 'string' ? r.description : '',
    playUrl,
    thumbnail,
    thumbnailWebp: safeLocalPath(r.thumbnailWebp) ?? undefined,
    thumbnailSrcset: safeSrcset(r.thumbnailSrcset),
    status: isNonEmptyString(r.status) ? r.status.toLowerCase() : 'live',
    repo: safeHttpsUrl(r.repo) ?? undefined,
    external: r.external === true ? true : undefined,
    howItWasMade: isNonEmptyString(r.howItWasMade) ? r.howItWasMade.trim() : undefined,
    minPlayers: positiveInt(r.minPlayers),
    maxPlayers: positiveInt(r.maxPlayers),
    minWidth: minSize(r.minWidth),
    minHeight: minSize(r.minHeight),
    minWidthLandscape: minSize(r.minWidthLandscape),
    minHeightLandscape: minSize(r.minHeightLandscape),
    cloudSave: r.cloudSave === true && r.external !== true ? true : undefined,
    moveCode: r.moveCode === true && r.external !== true ? true : undefined,
    deviceCopy: r.deviceCopy === true && r.external !== true ? true : undefined,
    online: r.online === true && r.external !== true ? true : undefined,
    daily: r.daily === true ? true : undefined,
    // A Steam game plays here as a demo and is never sold on the site: its price, if any, is ignored.
    priceCents: isSteamUrl(r.steamUrl) ? undefined : priceCents(r.priceCents, r.external),
    steamUrl: r.external !== true && isSteamUrl(r.steamUrl) ? new URL(r.steamUrl).href : undefined,
  };
}

/** Waits before each retry of a failed games.json fetch. A blip on a phone's connection rarely lasts longer. */
const RETRY_DELAYS_MS = [400, 1200];

async function fetchGames(): Promise<Game[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch('/games.json', { cache: 'no-cache' });
      // A 4xx will not get better by asking again; a 5xx or a dropped connection might.
      if (!res.ok) throw Object.assign(new Error(`games.json: HTTP ${res.status}`), { retry: res.status >= 500 });
      const data: unknown = await res.json();
      if (!Array.isArray(data)) throw Object.assign(new Error('games.json must be an array'), { retry: false });
      return data.map(parseGame).filter((g): g is Game => g !== null);
    } catch (err) {
      const retry = (err as { retry?: boolean }).retry !== false;
      if (!retry || attempt >= RETRY_DELAYS_MS.length) throw err;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

let pending: Promise<Game[]> | null = null;

/**
 * The game list. Callers at the same moment (the grid, the feedback form's game menu, connection hints) share one
 * request, which retries a couple of times on a dropped connection or a server error. Once it settles, the next call
 * asks again.
 */
export function loadGames(): Promise<Game[]> {
  pending ??= fetchGames().finally(() => {
    pending = null;
  });
  return pending;
}

/** Tiny DOM helper: text content only, never innerHTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value !== undefined) node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

/** Status values become a CSS modifier; anything unexpected maps to a neutral style. */
export function statusClass(status: string): string {
  return /^[a-z-]+$/.test(status) ? `status status-${status}` : 'status';
}
