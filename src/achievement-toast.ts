import './achievement-toast.css';
import { el } from './games';
import { BADGE_ICONS, type Badge } from './shared/player-stats.mjs';

/** How long each pop-up stays up, entrance and exit included. */
const SHOW_MS = 5200;
/** Matches the exit animation in achievement-toast.css. */
const LEAVE_MS = 450;

interface Toast {
  icon: string;
  label: string;
  name: string;
  detail: string;
}

const queue: Toast[] = [];
let busy = false;
let region: HTMLElement | null = null;

function regionIn(mount: HTMLElement): HTMLElement {
  if (region?.parentElement !== mount) {
    region?.remove();
    // A polite live region: a screen reader reads each badge without cutting off the game's own speech.
    region = el('div', { class: 'ach-region', role: 'status', 'aria-live': 'polite' });
    mount.append(region);
  }
  return region;
}

function next(mount: HTMLElement): void {
  const t = queue.shift();
  if (!t) {
    busy = false;
    return;
  }
  busy = true;
  const toast = el(
    'div',
    { class: 'ach-toast' },
    el('span', { class: 'ach-icon', 'aria-hidden': 'true' }, t.icon),
    el('span', { class: 'ach-text' }, el('span', { class: 'ach-label' }, t.label), el('span', { class: 'ach-name' }, t.name), el('span', { class: 'ach-desc' }, t.detail)),
  );
  regionIn(mount).replaceChildren(toast);
  window.setTimeout(() => toast.classList.add('is-leaving'), SHOW_MS - LEAVE_MS);
  window.setTimeout(() => {
    toast.remove();
    next(mount);
  }, SHOW_MS);
}

/**
 * Shows each badge as a pop-up on top of the game, one after another, and then one for `more` others when there are
 * any. Mount inside the element that goes full screen. The pop-ups never take a touch or a click: the game keeps
 * playing under them.
 */
export function showAchievements(mount: HTMLElement, badges: Badge[], more = 0): void {
  for (const b of badges) queue.push({ icon: BADGE_ICONS[b.id] ?? '🏅', label: 'Achievement unlocked', name: b.name, detail: b.description });
  if (more > 0) {
    queue.push({ icon: '🏅', label: 'Achievements unlocked', name: `+${more} more ${more === 1 ? 'badge' : 'badges'}`, detail: 'See them all on your account page' });
  }
  if (!busy) next(mount);
}
