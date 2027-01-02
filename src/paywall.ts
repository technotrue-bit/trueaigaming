import { el, type Game } from './games';
import { isSteamTest, steamLink } from './steam';

/**
 * The lock for a paid game. A game is paid when its games.json entry has `priceCents` (the server charges from
 * server/paid-games.mjs, and scripts/paywall.test.mjs keeps the two in step). It only locks when the build also sets
 * VITE_PAYWALL_ENABLED to 'true', so the switch and the price list both have to be on.
 *
 * Locked, the game shows grayed out with a Buy now button: on its card, on its page and on the play screen. Signed in
 * and owning the game, it plays at once, as before, from the site's own copy (src/offline.ts), which a buyer can keep
 * on the device to play offline. Buy opens Stripe's own checkout page (card details never reach this site). Stripe
 * sends the player back with ?bought=1; the page then waits a few seconds for Stripe's webhook to give the account the
 * game, and starts it.
 *
 * A game that is on Steam (games.json `steamUrl`) is never locked here: it plays free as a demo (src/steam.ts). The
 * paywall is for games sold on this site, like a submitted game whose maker wants to charge.
 *
 * Two test views, on preview builds only (never on trueaigaming.com), for Flag Pop as if it cost $4.99:
 * `?paywall=demo` shows it locked (Buy charges nothing), and `?paywall=owned` shows it bought.
 */

export const PAYWALL_ENABLED = import.meta.env.VITE_PAYWALL_ENABLED === 'true';
const ACCOUNTS_ON = import.meta.env.VITE_SUBMISSIONS_ENABLED === 'true';
const DEMO_CENTS = 499;
/** The game the preview test views lock, as an example of a paid game. */
export const DEMO_GAME = 'flag-catch';
/** How long a bought game keeps opening offline after the last online check of the account. */
const OFFLINE_DAYS = 30;
const OWNED_KEY = 'tag:owned';

export type PaywallDemo = 'demo' | 'owned' | null;

/** Which preview test view is on: only with ?paywall=demo or ?paywall=owned, and only away from the live site. */
export function paywallDemo(search: string = location.search, host: string = location.hostname): PaywallDemo {
  const mode = new URLSearchParams(search).get('paywall');
  if (mode !== 'demo' && mode !== 'owned') return null;
  return host !== 'trueaigaming.com' && host !== 'www.trueaigaming.com' ? mode : null;
}

/** The demo lock screen: only with ?paywall=demo, and only away from the live site. */
export function isPaywallDemo(search: string = location.search, host: string = location.hostname): boolean {
  return paywallDemo(search, host) === 'demo';
}

/** The game's price when it is for sale (locked or owned), or 0 when it plays free. */
export function salePrice(game: Game, demo: PaywallDemo = paywallDemo()): number {
  // A game sold on Steam plays here as a free demo (src/steam.ts) and is never sold on the site.
  if (steamLink(game)) return 0;
  if (demo) return game.id === DEMO_GAME ? (game.priceCents ?? DEMO_CENTS) : 0;
  return PAYWALL_ENABLED && game.priceCents ? game.priceCents : 0;
}

/** The price to lock this game at, or 0 when it plays free. */
export function lockPrice(game: Game, demo: PaywallDemo = paywallDemo()): number {
  return salePrice(game, demo);
}

export function priceText(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface OwnedCopy {
  user: string;
  ids: string[];
  at: number;
}

/** The last owned list read online, kept so a bought game still opens offline for OFFLINE_DAYS. */
function readOwnedCopy(now = Date.now()): OwnedCopy | null {
  try {
    const raw = JSON.parse(localStorage.getItem(OWNED_KEY) ?? 'null') as Partial<OwnedCopy> | null;
    if (!raw || typeof raw.user !== 'string' || !Array.isArray(raw.ids) || typeof raw.at !== 'number') return null;
    if (now - raw.at > OFFLINE_DAYS * 86_400_000 || raw.at > now + 60_000) return null;
    return { user: raw.user, ids: raw.ids.filter((g): g is string => typeof g === 'string'), at: raw.at };
  } catch {
    return null;
  }
}

function keepOwnedCopy(user: string, ids: string[]): void {
  try {
    localStorage.setItem(OWNED_KEY, JSON.stringify({ user, ids, at: Date.now() }));
  } catch {
    /* Private mode: it just won't open offline. */
  }
}

/**
 * The player's paid games, or null when signed out or when it can't be read. With no connection, the list from the
 * last online check (within OFFLINE_DAYS) stands in, so a bought game keeps opening offline.
 */
export async function ownedGames(): Promise<string[] | null> {
  if (paywallDemo() === 'owned') return [DEMO_GAME];
  if (!ACCOUNTS_ON) return null;
  const offline = () => {
    const copy = readOwnedCopy();
    return copy ? copy.ids : null;
  };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return offline();
  try {
    const { supabase } = await import('./account/client');
    const { data } = await supabase.auth.getSession();
    if (!data.session) return navigator.onLine === false ? offline() : null;
    const { apiFetch } = await import('./account/api');
    const reply = await apiFetch<{ owned?: unknown }>('/api/purchases');
    const ids = Array.isArray(reply.owned) ? reply.owned.filter((g): g is string => typeof g === 'string') : [];
    keepOwnedCopy(data.session.user.id, ids);
    return ids;
  } catch (err) {
    // No answer at all (no signal: status 0) falls back to the kept list; an answer from the server does not.
    const status = (err as { status?: unknown } | null)?.status;
    return typeof status === 'number' && status > 0 ? null : offline();
  }
}

/** True when players can sign in (and so buy) on this build. */
export function accountsOpen(): boolean {
  return ACCOUNTS_ON;
}

/**
 * Opens Stripe's checkout page for the game. Only a checkout.stripe.com address is followed; anything else, or no
 * answer, puts a message in `status` and lets the player try again.
 */
export async function startCheckout(gameId: string, button: HTMLButtonElement, status: HTMLElement): Promise<void> {
  button.disabled = true;
  status.textContent = 'Opening checkout…';
  try {
    const { apiFetch } = await import('./account/api');
    const reply = await apiFetch<{ url?: unknown }>('/api/purchases', { method: 'POST', body: JSON.stringify({ game: gameId }) });
    const url = typeof reply.url === 'string' ? reply.url : '';
    if (!url.startsWith('https://checkout.stripe.com/')) throw new Error('Checkout did not open');
    location.assign(url);
  } catch (err) {
    button.disabled = false;
    status.textContent = err instanceof Error && err.name === 'ApiError' ? err.message : 'Checkout did not open, try again';
  }
}

/** The label of a locked game's buttons. */
export function buyLabel(cents: number): string {
  return `Buy now · ${priceText(cents)}`;
}

/**
 * Shows a card or game page as locked: grayed out with Buy now, until `openOwned` finds the player owns it.
 * `cover` gets the grayed look and the badge; `buttons` read Buy now. Matches the markup scripts/seo.mjs writes.
 */
export function showLocked(root: HTMLElement, cover: HTMLElement | null, buttons: HTMLElement[], cents: number): void {
  root.classList.add('is-locked');
  root.dataset.lock = '';
  if (cover && !cover.querySelector('.lock-badge')) {
    cover.append(el('span', { class: 'lock-badge' }, el('span', { 'aria-hidden': 'true' }, '🔒 '), buyLabel(cents)));
  }
  for (const b of buttons) {
    if (b.querySelector('.when-locked')) continue;
    const open = el('span', { class: 'when-open' }, ...Array.from(b.childNodes));
    b.replaceChildren(open, el('span', { class: 'when-locked' }, buyLabel(cents)));
  }
}

/** Takes the lock look off every locked card or page of a game the player owns. */
export async function openOwned(): Promise<void> {
  if (!document.querySelector('[data-lock]')) return;
  const owned = await ownedGames();
  if (!owned?.length) return;
  for (const node of document.querySelectorAll<HTMLElement>('[data-lock]')) {
    const id = node.dataset.game ?? node.closest<HTMLElement>('[data-game]')?.dataset.game;
    if (id && owned.includes(id)) node.classList.remove('is-locked');
  }
}

/** On a preview test view (paywall or Steam demo), a link to the game's page or play page carries the view along. */
export function demoHref(href: string): string {
  const demo = paywallDemo();
  const steam = isSteamTest();
  if (!demo && !steam) return href;
  const url = new URL(href, location.href);
  if (demo) url.searchParams.set('paywall', demo);
  if (steam) url.searchParams.set('steam', 'demo');
  return url.pathname + url.search;
}

/**
 * Resolves once the player may play this game: at once for a free game or one they own. Otherwise it shows the lock
 * screen in `mount` and resolves only after a purchase comes through.
 */
export async function unlockGame(game: Game, mount: HTMLElement): Promise<void> {
  const demo = paywallDemo();
  const cents = lockPrice(game, demo);
  if (!cents) return;
  if (demo === 'owned') return;

  const status = el('p', { class: 'paywall-status', role: 'status' });
  const show = (...children: (Node | string)[]) =>
    mount.replaceChildren(
      el(
        'div',
        { class: 'paywall' },
        el('img', { class: 'paywall-shot', src: game.thumbnailWebp ?? game.thumbnail, alt: '', decoding: 'async' }),
        el(
          'div',
          { class: 'stage-msg paywall-box' },
          el('p', { class: 'paywall-lock', 'aria-hidden': 'true' }, '🔒'),
          el('h2', {}, game.name),
          el('p', {}, `Buy ${game.name} once for ${priceText(cents)} and it's yours on any device where you sign in.`),
          el(
            'ul',
            { class: 'paywall-perks' },
            el('li', {}, 'Install it and play offline, with no website to open'),
            el('li', {}, 'Every update is free'),
          ),
          ...children,
          status,
          el('a', { class: 'btn btn-link', href: '/' }, 'Back to the arcade'),
        ),
      ),
    );
  const buyButton = () => el('button', { class: 'btn btn-primary btn-lg paywall-buy', type: 'button' }, buyLabel(cents));

  if (demo) {
    const buy = buyButton();
    buy.addEventListener('click', () => {
      status.textContent = "Test mode: payments aren't set up yet, so nothing was charged.";
    });
    show(buy, el('p', { class: 'paywall-note' }, 'Preview only. The live site never shows this test screen.'));
    return new Promise<void>(() => {});
  }

  if (!ACCOUNTS_ON) {
    show(el('p', {}, "Buying isn't open yet. Check back soon."));
    return new Promise<void>(() => {});
  }

  status.textContent = 'Checking your games…';
  show();
  const back = new URLSearchParams(location.search).get('bought') === '1';
  let owned = await ownedGames();
  // Just back from Stripe: its webhook usually lands within a second or two, so look again for about twelve seconds.
  for (let i = 0; back && owned !== null && !owned.includes(game.id) && i < 8; i++) {
    status.textContent = 'Finishing your purchase…';
    await sleep(1500);
    owned = await ownedGames();
  }
  if (owned?.includes(game.id)) return;
  if (owned === null) {
    status.textContent = navigator.onLine === false ? "You're offline. Connect once to sign in, then it plays offline." : '';
    show(el('a', { class: 'btn btn-primary btn-lg', href: '/account' }, 'Sign in to buy'), el('p', { class: 'paywall-note' }, 'Already bought it? Sign in and it opens.'));
    return new Promise<void>(() => {});
  }

  status.textContent = back ? "Your payment went through, but the game isn't on your account yet. Refresh in a minute." : '';
  const buy = buyButton();
  buy.addEventListener('click', () => void startCheckout(game.id, buy, status));
  show(buy);
  return new Promise<void>(() => {});
}
