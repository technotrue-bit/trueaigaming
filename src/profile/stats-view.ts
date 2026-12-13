import './stats.css';
import { el } from '../games';
import { FLAG_POP_ANIMALS, FLAG_POP_WORLDS, GAME_NAMES, MAX_STARS, formatPlayTime, type PlayerStats } from '../shared/player-stats.mjs';

/** One icon a badge, by id. Text only, so nothing loads. */
const BADGE_ICONS: Record<string, string> = {
  'first-match': '🏁',
  'first-win': '🏆',
  regular: '🎯',
  champion: '👑',
  'points-1k': '💰',
  'world-traveler': '🧭',
  'daily-3': '🔥',
  'daily-7': '📅',
  'daily-30': '⚡',
  'stars-10': '⭐',
  'stars-all': '🌟',
  master: '🐾',
  'hour-1': '⏱️',
  'hours-10': '⌛',
  explorer: '🗺️',
};

const number = new Intl.NumberFormat('en-US');
const n = (v: number): string => number.format(v);

function tile(label: string, value: string, sub = '', hot = false): HTMLLIElement {
  return el(
    'li',
    { class: hot ? 'stats-tile is-hot' : 'stats-tile' },
    el('span', { class: 'stats-value' }, value),
    el('span', { class: 'stats-label' }, label),
    ...(sub ? [el('span', { class: 'stats-sub' }, sub)] : []),
  );
}

/** The stat tiles: play time, then Flag Pop's numbers when there is a save. */
function tiles(stats: PlayerStats): HTMLLIElement[] {
  const top = stats.games[0];
  const out = [tile('Time played', formatPlayTime(stats.seconds), top ? `Most: ${GAME_NAMES[top.game] ?? top.game}` : '')];
  const f = stats.flagPop;
  if (!f) return out;
  const rate = f.played ? Math.round((f.wins / f.played) * 100) : 0;
  out.push(
    tile('Matches', n(f.played), 'Flag Pop'),
    tile('Wins', n(f.wins), f.played ? `${rate}% win rate` : ''),
    tile('Points', n(f.points)),
    tile('Best score', n(f.bestScore), f.bestWorld ? (FLAG_POP_WORLDS as Record<string, string>)[f.bestWorld] ?? '' : ''),
    tile('Daily streak', `${n(stats.daily.current)} ${stats.daily.current === 1 ? 'day' : 'days'}`, `Best: ${n(stats.daily.best)}`, stats.daily.current >= 3),
    tile('Stars', `${n(f.stars)} / ${MAX_STARS}`),
  );
  if (f.topAnimal) {
    const name = (FLAG_POP_ANIMALS as Record<string, string>)[f.topAnimal.animal] ?? f.topAnimal.animal;
    out.push(tile('Top animal', name, `Mastery level ${f.topAnimal.level}`));
  }
  return out;
}

function badge(b: PlayerStats['badges'][number]): HTMLLIElement {
  const children: Node[] = [
    el('span', { class: 'stats-badge-icon', 'aria-hidden': 'true' }, BADGE_ICONS[b.id] ?? '🏅'),
    el('span', { class: 'stats-badge-name' }, b.name),
    el('span', { class: 'stats-badge-desc' }, b.earned ? b.description : `${b.description} (${n(b.have)} / ${n(b.goal)})`),
  ];
  if (!b.earned) {
    const meter = el('span', { class: 'stats-meter', 'aria-hidden': 'true' }, el('span', {}));
    (meter.firstElementChild as HTMLElement).style.width = `${Math.round((b.have / b.goal) * 100)}%`;
    children.push(meter);
  }
  return el('li', { class: b.earned ? 'stats-badge' : 'stats-badge is-locked', 'aria-label': `${b.name}: ${b.earned ? 'earned' : 'not earned yet'}` }, ...children);
}

/**
 * Fills `root` with the tiles and badges. Earned badges come first. With `lockedToo` off (the public profile) only
 * earned badges show, with a line for the rest; the account page shows every badge with its progress.
 */
export function renderStats(root: HTMLElement, stats: PlayerStats, { lockedToo }: { lockedToo: boolean }): void {
  const earned = stats.badges.filter((b) => b.earned);
  const locked = stats.badges.filter((b) => !b.earned);
  const shown = lockedToo ? [...earned, ...locked] : earned;
  const nodes: Node[] = [el('ul', { class: 'stats-tiles' }, ...tiles(stats))];
  nodes.push(el('h3', { class: 'stats-badges-head' }, `Badges · ${earned.length} of ${stats.badges.length}`));
  if (shown.length) nodes.push(el('ul', { class: 'stats-badges' }, ...shown.map(badge)));
  if (!lockedToo && !earned.length) nodes.push(el('p', { class: 'stats-note' }, 'No badges yet.'));
  root.replaceChildren(...nodes);
}
