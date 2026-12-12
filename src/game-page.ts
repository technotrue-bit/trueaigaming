// Entry for the generated /games/<id>/ pages (see scripts/seo.mjs). The page itself is static HTML.
import { trackShares } from './analytics';
import './style.css';
import './game-page.css';
import { attachFeedback } from './feedback';
import { bootPage } from './shared/page-boot.mjs';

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

bootPage({
  bind: [
    () =>
      attachFeedback(document.getElementById('feedback') as HTMLButtonElement, {
        currentGame: () => document.body.dataset.game,
      }),
    () => trackShares(() => document.body.dataset.game),
    wireMenus,
  ],
  setup: wireGallery,
  onError() {
    // Feedback, share tracking, the gallery and the menus must not blank a static game page.
  },
});
