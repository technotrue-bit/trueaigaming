import '../style.css';
import { el } from '../games';
import { SUBMISSIONS_ENABLED, supabase } from '../account/client';
import { drawAvatar, drawBanner } from '../profile-look-view';
import { bootPage } from '../shared/page-boot.mjs';
import { validateHandle } from '../shared/submission-rules.mjs';
import type { PlayerStats } from '../shared/player-stats.mjs';
import { renderStats } from './stats-view';

const CLOSED = 'Submissions are not open yet';
const LOADING = 'Loading…';
const NOT_FOUND = 'No player with that handle.';
const FALLBACK = 'Something went wrong, try again.';

/** The only profile fields this page reads. RLS makes these public. */
interface ProfileRow {
  handle: string;
  display_name: string | null;
  avatar?: string | null;
  banner?: string | null;
}

/** The only submission fields this page reads. The query returns approved rows only. */
interface GameRow {
  slug: string;
  name: string;
  description: string | null;
}

// Every lookup returns null when the element is missing, so a missing element cannot blank the page.
const byId = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

const pageHead = byId<HTMLElement>('page-head');
const notice = byId<HTMLParagraphElement>('notice');
const retry = byId<HTMLButtonElement>('retry');
const player = byId<HTMLElement>('player');
const playerName = byId<HTMLHeadingElement>('player-name');
const playerHandle = byId<HTMLParagraphElement>('player-handle');
const playerBanner = byId<HTMLElement>('player-banner');
const playerAvatar = byId<HTMLElement>('player-avatar');
const empty = byId<HTMLParagraphElement>('empty');
const list = byId<HTMLUListElement>('games');
const statsSection = byId<HTMLElement>('stats');
const statsBody = byId<HTMLElement>('stats-body');

/** Shows one message in the notice. Try again shows only when a retry can help. */
function setNotice(text: string, canRetry = false): void {
  if (notice) {
    notice.textContent = text;
    notice.hidden = text === '';
  }
  if (retry) retry.hidden = !canRetry;
}

function hidePlayer(): void {
  if (player) player.hidden = true;
}

/**
 * The handle from /u/<handle>, decoded and checked with the shared rules, so only a-z, 0-9 and hyphens reach a query.
 * Null when the path has no valid handle. A malformed escape also gives null, so it shows the not-found text.
 */
function handleFromPath(): string | null {
  const match = /^\/u\/([^/]+)\/?$/.exec(location.pathname);
  if (!match) return null;
  let raw: string;
  try {
    raw = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const checked = validateHandle(raw);
  return checked.ok ? checked.value : null;
}

/** One approved game. The link goes to the game page by its slug, encoded. Text only. */
function gameItem(row: GameRow): HTMLLIElement {
  const children: Node[] = [el('a', { class: 'profile-game-link', href: `/games/${encodeURIComponent(row.slug)}/` }, row.name)];
  const description = row.description?.trim() ?? '';
  if (description) children.push(el('p', { class: 'profile-game-desc' }, description));
  return el('li', { class: 'profile-game' }, ...children);
}

/** Fills the profile. The heading is the display name, or the handle when there is none. */
function showPlayer(profile: ProfileRow, games: GameRow[]): void {
  const displayName = profile.display_name?.trim() ?? '';
  if (playerName) playerName.textContent = displayName || `@${profile.handle}`;
  // drawBanner and drawAvatar only turn known presets and the site's own upload addresses into pictures.
  if (playerBanner) drawBanner(playerBanner, profile.banner);
  if (playerAvatar) drawAvatar(playerAvatar, profile.avatar, profile.display_name, profile.handle);
  if (playerHandle) {
    playerHandle.textContent = `@${profile.handle}`;
    playerHandle.hidden = displayName === '';
  }
  if (list) list.replaceChildren(...games.map(gameItem));
  if (empty) empty.hidden = games.length > 0;
  if (player) player.hidden = false;
  setNotice('');
}

/**
 * The player's public stats from /api/stats, shown under their games. Stats are extra: a player who turned them off,
 * an older server without the route, or any failure leaves the section hidden and the rest of the page as it is.
 */
async function loadStats(handle: string): Promise<void> {
  if (!statsSection || !statsBody) return;
  statsSection.hidden = true;
  try {
    const res = await fetch(`/api/stats?handle=${encodeURIComponent(handle)}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return;
    const reply = (await res.json()) as { ok?: boolean; hidden?: boolean; stats?: PlayerStats };
    if (!reply.ok || reply.hidden || !reply.stats || !Array.isArray(reply.stats.badges)) return;
    renderStats(statsBody, reply.stats, { lockedToo: false });
    statsSection.hidden = false;
  } catch {
    // Left hidden.
  }
}

/**
 * Reads the profile, then the owner's approved games. Never rejects. Any failure, including a missing Supabase setting,
 * shows the fixed text with Try again. The error itself is never shown or logged.
 */
async function load(): Promise<void> {
  // With the flag off, nothing is queried.
  if (!SUBMISSIONS_ENABLED) return;
  setNotice(LOADING);
  hidePlayer();
  try {
    const handle = handleFromPath();
    if (!handle) {
      setNotice(NOT_FOUND);
      return;
    }

    // Anyone can read profile handles, display names and looks under RLS. Only those columns are selected.
    let profileReply = await supabase.from('profiles').select('handle, display_name, avatar, banner').eq('handle', handle).maybeSingle();
    // 42703 is "no such column": the looks migration (0005) has not run yet. Read the profile without its looks.
    if (profileReply.error?.code === '42703') {
      profileReply = await supabase.from('profiles').select('handle, display_name').eq('handle', handle).maybeSingle();
    }
    if (profileReply.error) throw new Error('profile read failed');
    const profile = profileReply.data as ProfileRow | null;
    if (!profile) {
      setNotice(NOT_FOUND);
      return;
    }

    // Anyone can read approved submissions under RLS. The owner is matched by handle through the embedded profile, so
    // the profile id is never read. The embed names the owner key because submissions has two keys to profiles.
    const gamesReply = await supabase
      .from('submissions')
      .select('slug, name, description, profiles!submissions_owner_id_fkey!inner(handle)')
      .eq('status', 'approved')
      .eq('profiles.handle', handle)
      .order('name', { ascending: true });
    if (gamesReply.error) throw new Error('games read failed');
    showPlayer(profile, (gamesReply.data ?? []) as GameRow[]);
    void loadStats(profile.handle);
  } catch {
    setNotice(FALLBACK, true);
  }
}

bootPage({
  bind: [() => retry?.addEventListener('click', () => void load())],
  setup() {
    if (!SUBMISSIONS_ENABLED) {
      setNotice(CLOSED);
      return;
    }
    if (pageHead) pageHead.hidden = false;
  },
  start: load,
  onError() {
    setNotice(FALLBACK, true);
  },
});
