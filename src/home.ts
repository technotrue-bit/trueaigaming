import './account-pill';
import { trackEvent } from './analytics';
import { attachFeedback } from './feedback';
import { el, loadGames, statusClass, type Game } from './games';
import { bootPage } from './shared/page-boot.mjs';
import { demoHref, openOwned, salePrice, showLocked } from './paywall';
import { showDemo, steamLink } from './steam';

/** Same as CARD_SIZES in scripts/perf.mjs. */
const CARD_SIZES = '(min-width: 800px) 400px, calc(100vw - 2rem)';

const grid = document.getElementById('grid') as HTMLUListElement;
const count = document.getElementById('count') as HTMLParagraphElement;

/** The thumbnail, with a WebP source when there is one. Same markup as thumbHtml() in scripts/seo.mjs. */
function thumbImg(game: Game, index: number): HTMLElement {
  const img = el('img', {
    src: game.thumbnail,
    alt: `${game.name} screenshot`,
    width: '1280',
    height: '720',
    decoding: 'async',
    loading: index < 2 ? 'eager' : 'lazy',
    ...(index === 0 ? { fetchpriority: 'high' } : {}),
  });
  if (!game.thumbnailWebp) return img;
  const source = game.thumbnailSrcset
    ? el('source', { type: 'image/webp', srcset: game.thumbnailSrcset, sizes: CARD_SIZES })
    : el('source', { type: 'image/webp', srcset: game.thumbnailWebp });
  return el('picture', {}, source, img);
}

function card(game: Game, index: number): HTMLLIElement {
  const img = thumbImg(game, index);

  // Hosted games play at /play.html. External games open their own site in a new tab (same as scripts/seo.mjs).
  const playLink = game.external
    ? { href: game.playUrl, target: '_blank', rel: 'noopener noreferrer' }
    : { href: `/play.html?id=${encodeURIComponent(game.id)}` };
  // The cover opens the game's page (screenshots, how to play, modes, what's new); Play now skips straight to the game.
  const gamePage = `/games/${encodeURIComponent(game.id)}/`;
  const cover = el(
    'a',
    { class: 'card-cover', href: gamePage, 'aria-label': `See ${game.name}: screenshots, how to play and more` },
    img,
    el('span', { class: statusClass(game.status) }, game.status),
  );

  // One Play button. The play page's own controls can still open a hosted game in a new tab.
  const actions = el('div', { class: 'card-actions' }, el('a', { class: 'btn btn-primary btn-play', ...playLink }, 'Play now'));
  if (game.repo) {
    actions.append(el('a', { class: 'btn btn-link', href: game.repo, target: '_blank', rel: 'noopener' }, 'Source'));
  }
  // Same chips as cardHtml() in scripts/seo.mjs.
  const players = playersText(game);
  const chips = [...(players ? [el('li', {}, players)] : []), ...(game.daily ? [el('li', { class: 'fact-daily' }, '★ Daily challenge')] : [])];
  const facts = chips.length ? el('ul', { class: 'card-facts' }, ...chips) : null;

  const head = el('div', { class: 'card-head' }, el('h3', { class: 'card-title' }, el('a', { href: gamePage }, game.name)));
  const how = game.howItWasMade ? el('div', { class: 'card-how', id: `how-${game.id}`, hidden: '' }, el('p', {}, game.howItWasMade)) : null;
  if (game.howItWasMade) {
    head.append(
      el(
        'button',
        { class: 'card-info', type: 'button', 'aria-expanded': 'false', 'aria-controls': `how-${game.id}`, 'aria-label': `How ${game.name} was made` },
        el('span', { 'aria-hidden': 'true' }, 'i'),
      ),
    );
  }

  return el(
    'li',
    { class: 'card', 'data-game': game.id },
    cover,
    el('div', { class: 'card-body' }, head, el('p', { class: 'card-desc' }, game.description), ...(facts ? [facts] : []), ...(how ? [how] : []), actions),
  );
}

/** Same markup as COMING_SOON_HTML in scripts/seo.mjs. */
function comingSoonCard(): HTMLLIElement {
  return el('li', { class: 'card card-soon' }, el('p', { class: 'card-soon-text' }, 'More games soon'));
}

/** Players shown on the card, e.g. "1–4 players". Matches playersText() in scripts/seo.mjs. */
function playersText(game: Game): string {
  const { minPlayers: min, maxPlayers: max } = game;
  if (!max) return '';
  if (!min || min === max) return `${max} ${max === 1 ? 'player' : 'players'}`;
  return `${min}–${max} players`;
}

/** The games the grid shows, for the locked-game pop-up. */
let shown: Game[] = [];

/**
 * A tap on a locked game's card (its picture, title, text or Buy now) opens a pop-up with its screenshots, the price
 * and how to pay, instead of leaving the page. Runs before the grid's other click handlers, which skip a handled tap.
 * The info button and a Source link keep doing their own thing, and a Ctrl or Cmd click still opens a new tab.
 */
function wireLockedCards(): void {
  grid.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const target = event.target as Element;
      const card = target.closest<HTMLLIElement>('li.card.is-locked[data-game]');
      if (!card || target.closest('.card-info, a[target="_blank"]')) return;
      const game = shown.find((g) => g.id === card.dataset.game);
      if (!game) return;
      event.preventDefault();
      trackEvent('locked_game_tapped', { game_id: game.id });
      void import('./buy-popup').then(({ openBuyPopup }) => openBuyPopup(game));
    },
    { capture: true },
  );
}

function wireGrid(): void {
  wireLockedCards();
  // Info button: show or hide the card's "How it was made" panel.
  grid.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('.card-info');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
    if (panel) panel.hidden = !open;
  });

  // game_card_clicked for any link on a game card, prerendered or client-rendered. position is the card's 0-based index.
  grid.addEventListener('click', (event) => {
    const card = (event.target as Element).closest('a')?.closest<HTMLLIElement>('li.card[data-game]');
    if (!card) return;
    trackEvent('game_card_clicked', { game_id: card.dataset.game!, position: [...grid.children].indexOf(card) });
  });

  // A tap anywhere else on a game card opens the game's page, like its cover and title do. Only Play now goes straight
  // into the game; Source and the info button keep doing their own thing.
  grid.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target as Element;
    if (target.closest('a, button, input, select, textarea, summary, label')) return;
    const card = target.closest<HTMLLIElement>('li.card[data-game]');
    if (!card) return;
    if (String(window.getSelection() ?? '').trim()) return; // they were selecting text, not tapping
    const link = card.querySelector<HTMLAnchorElement>('a.card-cover');
    if (!link) return;
    trackEvent('game_card_clicked', { game_id: card.dataset.game!, position: [...grid.children].indexOf(card) });
    if (event.metaKey || event.ctrlKey || event.shiftKey) window.open(link.href, '_blank', 'noopener');
    else window.location.assign(link.href);
  });
}

/**
 * The grid is prerendered from the same list at build time. Replace it only when the list the browser gets is not the
 * one that was prerendered; swapping identical cards would reload the images and shift the layout for nothing.
 */
function prerenderedMatches(games: Game[]): boolean {
  const ids = [...grid.querySelectorAll<HTMLLIElement>('li.card[data-game]')].map((li) => li.dataset.game);
  return ids.length === games.length && ids.every((id, i) => id === games[i].id);
}

/**
 * A paid game's card shows grayed out with Buy now, and as normal once the visitor owns it. Built cards carry the lock
 * when the paywall is on (scripts/seo.mjs); a preview's test view (?paywall=demo or owned) adds it here for Flag Pop.
 */
function lockCards(games: Game[]): void {
  shown = games;
  for (const li of grid.querySelectorAll<HTMLLIElement>('li.card[data-game]')) {
    const game = games.find((g) => g.id === li.dataset.game);
    const play = li.querySelector<HTMLAnchorElement>('a.btn-play');
    // A Steam game plays here as a free demo, with a Steam button (src/steam.ts). Built cards already show it.
    const steam = game ? steamLink(game) : null;
    if (steam && !li.hasAttribute('data-demo')) {
      if (play) play.href = demoHref(play.getAttribute('href') ?? '/');
      showDemo(li, li.querySelector('.card-cover'), play, steam);
    }
    const cents = game ? salePrice(game) : 0;
    if (!cents || li.hasAttribute('data-lock')) continue;
    if (play) play.href = demoHref(play.getAttribute('href') ?? '/');
    showLocked(li, li.querySelector('.card-cover'), play ? [play] : [], cents);
  }
  void openOwned();
}

async function fillGrid(): Promise<void> {
  try {
    const games = await loadGames();
    if (!prerenderedMatches(games)) {
      grid.replaceChildren(...games.map(card), comingSoonCard());
      if (games.length === 0) grid.append(el('li', { class: 'empty' }, 'No games yet. Check back soon!'));
    }
    count.textContent = `${games.length} ${games.length === 1 ? 'game' : 'games'} ready to play`;
    lockCards(games);
  } finally {
    grid.removeAttribute('aria-busy');
  }
}

// Warm the connection to a game's address when a finger or pointer lands on its card, so the play page's frame starts a
// little sooner. Each address is hinted once.
const warmed = new Set<string>();
function warmGame(event: Event): void {
  const link = (event.target as Element).closest?.<HTMLAnchorElement>('li.card[data-game] a[href^="/play.html"]');
  const id = link?.closest<HTMLLIElement>('li.card')?.dataset.game;
  if (!id || warmed.has(id)) return;
  warmed.add(id);
  void loadGames().then((games) => {
    const game = games.find((g) => g.id === id);
    if (!game || game.external) return;
    const hint = document.createElement('link');
    hint.rel = 'preconnect';
    hint.href = new URL(game.playUrl).origin;
    document.head.append(hint);
  });
}

bootPage({
  bind: [
    () => attachFeedback(document.getElementById('feedback') as HTMLButtonElement),
    () => grid.addEventListener('pointerdown', warmGame, { passive: true }),
    () => grid.addEventListener('mouseover', warmGame, { passive: true }),
  ],
  setup: wireGrid,
  start: fillGrid,
  onError(err) {
    // The cards prerendered at build time are the same list and already work: a failed refresh must not wipe them.
    if (grid.querySelector('li.card[data-game]')) {
      console.warn('Game list not refreshed; keeping the cards already on the page.', err);
    } else {
      console.error(err);
      grid.replaceChildren(el('li', { class: 'empty' }, 'Could not load the game list. Please refresh.'));
    }
    grid.removeAttribute('aria-busy');
  },
});
