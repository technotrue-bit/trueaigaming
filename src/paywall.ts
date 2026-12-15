import { el, type Game } from './games';

/**
 * The lock screen for a paid game on the play page. A game is paid when its games.json entry has `priceCents`
 * (the server charges from server/paid-games.mjs, and scripts/paywall.test.mjs keeps the two in step). It only
 * locks when the build also sets VITE_PAYWALL_ENABLED to 'true', so the switch and the price list both have to be on.
 *
 * Signed in and owning the game: it plays at once, as before. Otherwise the stage shows the price and a Buy button,
 * which opens Stripe's own checkout page (card details never reach this site). Stripe sends the player back with
 * ?bought=1; the page then waits a few seconds for Stripe's webhook to give the account the game, and starts it.
 *
 * `?paywall=demo` on a preview build (never on trueaigaming.com) shows the lock screen for any game, as if it cost
 * $4.99, so it can be tried before anything is set up. Its Buy button charges nothing.
 */

export const PAYWALL_ENABLED = import.meta.env.VITE_PAYWALL_ENABLED === 'true';
const ACCOUNTS_ON = import.meta.env.VITE_SUBMISSIONS_ENABLED === 'true';
const DEMO_CENTS = 499;

/** The demo lock screen: only with ?paywall=demo, and only away from the live site. */
export function isPaywallDemo(search: string = location.search, host: string = location.hostname): boolean {
  if (new URLSearchParams(search).get('paywall') !== 'demo') return false;
  return host !== 'trueaigaming.com' && host !== 'www.trueaigaming.com';
}

/** The price to lock this game at, or 0 when it plays free. */
export function lockPrice(game: Game, demo = isPaywallDemo()): number {
  if (demo) return game.priceCents ?? DEMO_CENTS;
  return PAYWALL_ENABLED && game.priceCents ? game.priceCents : 0;
}

export function priceText(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The player's paid games, or null when signed out or when it can't be read. */
async function ownedGames(): Promise<string[] | null> {
  if (!ACCOUNTS_ON) return null;
  try {
    const { supabase } = await import('./account/client');
    const { data } = await supabase.auth.getSession();
    if (!data.session) return null;
    const { apiFetch } = await import('./account/api');
    const reply = await apiFetch<{ owned?: unknown }>('/api/purchases');
    return Array.isArray(reply.owned) ? reply.owned.filter((g): g is string => typeof g === 'string') : [];
  } catch {
    return null;
  }
}

/**
 * Resolves once the player may play this game: at once for a free game or one they own. Otherwise it shows the lock
 * screen in `mount` and resolves only after a purchase comes through.
 */
export async function unlockGame(game: Game, mount: HTMLElement): Promise<void> {
  const demo = isPaywallDemo();
  const cents = lockPrice(game, demo);
  if (!cents) return;

  const status = el('p', { class: 'paywall-status', role: 'status' });
  const show = (...children: (Node | string)[]) =>
    mount.replaceChildren(
      el(
        'div',
        { class: 'stage-msg paywall' },
        el('h2', {}, game.name),
        el('p', {}, `Unlock ${game.name} for ${priceText(cents)}. You pay once, and it's yours on any device where you sign in.`),
        ...children,
        status,
        el('a', { class: 'btn btn-link', href: '/' }, 'Back to the arcade'),
      ),
    );

  if (demo) {
    const buy = el('button', { class: 'btn btn-primary btn-lg', type: 'button' }, `Buy for ${priceText(cents)}`);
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
    status.textContent = '';
    show(el('a', { class: 'btn btn-primary btn-lg', href: '/account' }, 'Sign in to buy'), el('p', { class: 'paywall-note' }, 'Already bought it? Sign in and it opens.'));
    return new Promise<void>(() => {});
  }

  status.textContent = back ? "Your payment went through, but the game isn't on your account yet. Refresh in a minute." : '';
  const buy = el('button', { class: 'btn btn-primary btn-lg', type: 'button' }, `Buy for ${priceText(cents)}`);
  buy.addEventListener('click', async () => {
    buy.disabled = true;
    status.textContent = 'Opening checkout…';
    try {
      const { apiFetch } = await import('./account/api');
      const reply = await apiFetch<{ url?: unknown }>('/api/purchases', { method: 'POST', body: JSON.stringify({ game: game.id }) });
      const url = typeof reply.url === 'string' ? reply.url : '';
      if (!url.startsWith('https://checkout.stripe.com/')) throw new Error('Checkout did not open');
      location.assign(url);
    } catch (err) {
      buy.disabled = false;
      status.textContent = err instanceof Error && err.name === 'ApiError' ? err.message : 'Checkout did not open, try again';
    }
  });
  show(buy);
  return new Promise<void>(() => {});
}
