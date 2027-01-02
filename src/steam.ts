import { el, type Game } from './games';
export { isSteamUrl } from './games';

/**
 * Games that are sold on Steam play here as a free demo, with a link to the full game on Steam. A game is a Steam game
 * when its games.json entry has `steamUrl` (a store.steampowered.com/app/ address). Such a game is never locked behind
 * the site's own paywall (src/paywall.ts), which stays for games that are sold here, like a submitted game whose maker
 * wants to charge.
 *
 * The play page tells the game to run its demo by adding ?demo=1 to the game's address. What the demo holds is up to
 * the game. When the demo is over, the game can post { type: 'tag:demo-end' } and the play page shows the Steam link.
 *
 * Preview test view (never on trueaigaming.com): `?steam=demo` shows Flag Pop as a Steam game, linking to Steam's
 * store front until it has a store page of its own.
 */

export const STEAM_TEST_GAME = 'flag-catch';
const STEAM_TEST_URL = 'https://store.steampowered.com/';

/** The preview test view: only with ?steam=demo, and only away from the live site. */
export function isSteamTest(search: string = location.search, host: string = location.hostname): boolean {
  return new URLSearchParams(search).get('steam') === 'demo' && host !== 'trueaigaming.com' && host !== 'www.trueaigaming.com';
}

/** Where the full game is sold, or null when the game plays in full here. */
export function steamLink(game: Pick<Game, 'id' | 'steamUrl'>, test: boolean = isSteamTest()): string | null {
  if (game.steamUrl) return game.steamUrl;
  return test && game.id === STEAM_TEST_GAME ? STEAM_TEST_URL : null;
}

/** The game's address with ?demo=1, which tells the game to run its demo. */
export function demoSrc(src: string): string {
  const url = new URL(src);
  url.searchParams.set('demo', '1');
  return url.href;
}

export const DEMO_LABEL = 'Play demo';
export const STEAM_LABEL = 'Get it on Steam';

/** The Steam button: opens the store page in a new tab. */
export function steamButton(url: string, className = 'btn btn-steam'): HTMLAnchorElement {
  return el('a', { class: className, href: url, target: '_blank', rel: 'noopener' }, STEAM_LABEL);
}

/**
 * Shows a card or game page as a Steam game: a "Free demo" badge on its picture, Play reads Play demo, and a Steam button
 * sits beside it. Same markup as scripts/seo.mjs writes for a game with steamUrl; used by the preview test view.
 */
export function showDemo(root: HTMLElement, cover: HTMLElement | null, play: HTMLElement | null, url: string): void {
  if (root.hasAttribute('data-demo')) return;
  root.dataset.demo = '';
  cover?.append(el('span', { class: 'demo-badge' }, 'Free demo'));
  if (play) {
    const label = [...play.childNodes].reverse().find((n) => n.nodeType === Node.TEXT_NODE && /Play now/.test(n.textContent ?? ''));
    if (label) label.textContent = (label.textContent ?? '').replace('Play now', DEMO_LABEL);
    else play.textContent = DEMO_LABEL;
    play.after(steamButton(url, play.classList.contains('btn-lg') ? 'btn btn-steam btn-lg' : 'btn btn-steam'));
  }
}

/**
 * On the play page: the HUD's Steam button links to the full game, and when the game says its demo is over
 * ({ type: 'tag:demo-end' } from the game's own frame), a panel offers Steam or another go at the demo.
 */
export function offerSteam(game: Game, button: HTMLAnchorElement, mount: HTMLElement): void {
  const url = steamLink(game);
  button.hidden = !url;
  if (!url) return;
  button.href = url;
  const origin = new URL(game.playUrl).origin;
  let panel: HTMLElement | null = null;
  window.addEventListener('message', (event: MessageEvent) => {
    const frame = mount.querySelector('iframe');
    if (!frame || event.source !== frame.contentWindow || event.origin !== origin) return;
    if ((event.data as { type?: unknown } | null)?.type !== 'tag:demo-end' || panel?.isConnected) return;
    const again = el('button', { class: 'btn btn-link', type: 'button' }, 'Play the demo again');
    again.addEventListener('click', () => location.reload());
    panel = el(
      'div',
      { class: 'offline-panel demo-end', role: 'dialog', 'aria-label': 'End of the demo' },
      el('h2', {}, "That's the end of the demo"),
      el('p', {}, `Get the full ${game.name} on Steam to keep playing.`),
      steamButton(url, 'btn btn-steam btn-lg'),
      again,
    );
    mount.append(panel);
  });
}
