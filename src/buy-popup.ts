import './buy-popup.css';
import { el, type Game } from './games';
import { accountsOpen, buyLabel, demoHref, ownedGames, paywallDemo, priceText, salePrice, startCheckout } from './paywall';

/**
 * The pop-up a locked game opens when it is tapped on the home page: a small version of the game's page with its
 * screenshots, a few facts, the price and how paying works, and Buy now. The screenshots and facts come from the game's
 * own page (/games/<id>/, built by scripts/seo.mjs), read once and kept; the thumbnail shows until they arrive.
 */

interface Shot {
  src: string;
  alt: string;
  caption: string;
}

interface Details {
  shots: Shot[];
  by: string;
  facts: string[];
}

const cache = new Map<string, Promise<Details | null>>();

/** Only pictures on this site's own paths: never an address from elsewhere. */
function localSrc(src: string | null): string | null {
  return src && src.startsWith('/') && !src.startsWith('//') ? src : null;
}

/** Reads the screenshots, author and fact chips from the game's built page. Null when the page can't be read. */
function readDetails(game: Game): Promise<Details | null> {
  let pending = cache.get(game.id);
  if (!pending) {
    pending = fetch(`/games/${encodeURIComponent(game.id)}/`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const shots: Shot[] = [];
        for (const fig of doc.querySelectorAll('figure.gp-slide')) {
          const img = fig.querySelector('img');
          const src = localSrc(img?.getAttribute('src') ?? null);
          if (!img || !src || shots.some((s) => s.src === src)) continue; // videos are left out
          shots.push({ src, alt: img.getAttribute('alt') ?? '', caption: fig.querySelector('figcaption')?.textContent?.trim() ?? '' });
        }
        const by = doc.querySelector('.gp-by')?.textContent?.trim() ?? '';
        // The price has its own box here, so the page's price chip ("Free", or "$4.99 to unlock") is left out.
        const facts = [...doc.querySelectorAll('.gp-facts li')]
          .map((li) => li.textContent?.trim() ?? '')
          .filter((f) => f && f !== 'Free' && !f.endsWith(' to unlock'));
        return { shots, by, facts };
      })
      .catch(() => {
        cache.delete(game.id); // try again next time
        return null;
      });
    cache.set(game.id, pending);
  }
  return pending;
}

function shotFigure(shot: Shot, first: boolean): HTMLElement {
  return el(
    'figure',
    { class: 'buy-pop-shot' },
    el('img', { src: shot.src, alt: shot.alt, decoding: 'async', ...(first ? {} : { loading: 'lazy' }) }),
    ...(shot.caption ? [el('figcaption', {}, shot.caption)] : []),
  );
}

let open: HTMLDialogElement | null = null;

/** Opens the pop-up for a locked game. Closes with ×, Escape or a tap outside it. */
export function openBuyPopup(game: Game): void {
  open?.close();
  const demo = paywallDemo();
  const cents = salePrice(game, demo);
  if (!cents) return;

  const thumb = localSrc(game.thumbnailWebp ?? game.thumbnail) ?? game.thumbnail;
  const shots = el('div', { class: 'buy-pop-shots', role: 'region', 'aria-label': `${game.name} screenshots`, tabindex: '0' });
  shots.append(shotFigure({ src: thumb, alt: `${game.name} screenshot`, caption: '' }, true));
  // Arrows step through the screenshots; a finger can also swipe the strip.
  const step = (dir: number) => shots.scrollBy({ left: dir * shots.clientWidth, behavior: 'smooth' });
  const prev = el('button', { class: 'buy-pop-arrow buy-pop-prev', type: 'button', 'aria-label': 'Previous screenshot' }, el('span', { 'aria-hidden': 'true' }, '‹'));
  const next = el('button', { class: 'buy-pop-arrow buy-pop-next', type: 'button', 'aria-label': 'Next screenshot' }, el('span', { 'aria-hidden': 'true' }, '›'));
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  const gallery = el('div', { class: 'buy-pop-gallery' }, shots, prev, next);
  const by = el('p', { class: 'buy-pop-by' });
  const facts = el('ul', { class: 'buy-pop-facts' });
  const status = el('p', { class: 'buy-pop-status', role: 'status' });
  const actions = el('div', { class: 'buy-pop-actions' });
  const title = `buy-pop-title-${game.id}`;
  const close = el('button', { class: 'buy-pop-close', type: 'button', 'aria-label': 'Close' }, el('span', { 'aria-hidden': 'true' }, '×'));

  const dialog = el(
    'dialog',
    { class: 'buy-pop', 'aria-labelledby': title },
    el(
      'div',
      { class: 'buy-pop-inner' },
      close,
      gallery,
      el(
        'div',
        { class: 'buy-pop-body' },
        el('h2', { id: title }, game.name),
        by,
        el('p', { class: 'buy-pop-desc' }, game.description),
        facts,
        el(
          'div',
          { class: 'buy-pop-price' },
          el('strong', {}, priceText(cents)),
          el('span', {}, 'Pay once. No subscription. Yours on every device where you sign in.'),
        ),
        el(
          'ul',
          { class: 'paywall-perks' },
          el('li', {}, 'Install it and play offline, with no website to open'),
          el('li', {}, 'Every update is free'),
        ),
        el('h3', {}, 'How to pay'),
        el(
          'p',
          { class: 'buy-pop-how' },
          "Buy now opens Stripe's secure checkout. Pay with a card, Apple Pay or Google Pay. TrueAIGaming never sees your card. Sign in first, so the game lands on your account.",
        ),
        actions,
        status,
        el('a', { class: 'btn btn-link buy-pop-more', href: demoHref(`/games/${encodeURIComponent(game.id)}/`) }, 'See the full game page'),
      ),
    ),
  );

  close.addEventListener('click', () => dialog.close());
  // A tap on the dimmed backdrop (the dialog box itself, outside its content) closes it.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (open === dialog) open = null;
  });

  const buyButton = () => el('button', { class: 'btn btn-primary btn-lg buy-pop-buy', type: 'button' }, buyLabel(cents));

  if (demo) {
    const buy = buyButton();
    buy.addEventListener('click', () => {
      status.textContent = "Test mode: payments aren't set up yet, so nothing was charged.";
    });
    actions.append(buy);
  } else if (!accountsOpen()) {
    status.textContent = "Buying isn't open yet. Check back soon.";
  } else {
    status.textContent = 'Checking your account…';
    void ownedGames().then((owned) => {
      if (!dialog.isConnected) return;
      status.textContent = '';
      if (owned?.includes(game.id)) {
        actions.append(el('a', { class: 'btn btn-primary btn-lg', href: `/play.html?id=${encodeURIComponent(game.id)}` }, 'You own it: Play now'));
      } else if (owned === null) {
        actions.append(el('a', { class: 'btn btn-primary btn-lg', href: '/account' }, 'Sign in to buy'));
        status.textContent = navigator.onLine === false ? "You're offline. Connect to sign in and buy." : 'Already bought it? Sign in and it opens.';
      } else {
        const buy = buyButton();
        buy.addEventListener('click', () => void startCheckout(game.id, buy, status));
        actions.append(buy);
      }
    });
  }

  document.body.append(dialog);
  open = dialog;
  dialog.showModal();
  close.focus();

  void readDetails(game).then((details) => {
    if (!details || !dialog.isConnected) return;
    if (details.by) by.textContent = details.by;
    facts.replaceChildren(...details.facts.map((f) => el('li', {}, f)));
    const more = details.shots.filter((s) => s.src !== thumb && s.src !== game.thumbnail);
    shots.append(...more.map((s) => shotFigure(s, false)));
  });
}
