// @ts-check
// The extra content on a game's page (/games/<id>/): screenshots and gameplay, how to play, controls, modes,
// characters and what's new. Each first-party game keeps it in content/games/<id>.json (see content/games/README.md).
// Build time only: nothing here ships to the browser, and none of it goes into games.json.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const DETAILS_DIR = resolve(import.meta.dirname, '..', 'content', 'games');

/**
 * @typedef {{ type: 'image', src: string, alt: string, caption?: string }
 *   | { type: 'video', src: string, poster?: string, alt: string, caption?: string }} MediaItem
 * @typedef {{ device: string, items: { input: string, action: string }[], note?: string }} ControlGroup
 * @typedef {{ name: string, description: string, image?: string }} Card
 * @typedef {{ date: string, title: string, notes: string[] }} Update
 * @typedef {object} GameDetails
 * @property {MediaItem[]} media Screenshots, GIFs and gameplay videos, after the game's own thumbnail.
 * @property {string[]} howToPlay Steps, in order.
 * @property {ControlGroup[]} controls One group per device (Keyboard, Touch, Gamepad...).
 * @property {string} modesTitle Heading of the modes section ("Modes" unless the game names them differently).
 * @property {Card[]} modes
 * @property {string} charactersTitle
 * @property {Card[]} characters
 * @property {boolean} cardMenu Modes and characters as a menu: names only, each opening to its details on a tap.
 * @property {boolean} cardsInAbout Modes and characters sit inside the About section, under its text, instead of in
 *   sections of their own.
 * @property {Update[]} updates Newest first.
 */

/** @param {string} s */
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** @param {unknown} v */
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
/** Same-origin path only: media are served from public/ next to the site. @param {unknown} v */
const localPath = (v) => (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.includes('\\') ? v : undefined);
/** @param {unknown} v */
const list = (v) => (Array.isArray(v) ? v : []);
/** @param {unknown} v @returns {Record<string, unknown>} */
const obj = (v) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : {});

/** @param {unknown} v @returns {Card[]} */
function cards(v) {
  return list(v).flatMap((raw) => {
    const r = obj(raw);
    const name = str(r.name);
    if (!name) return [];
    const image = localPath(r.image);
    return [{ name, description: str(r.description) ?? '', ...(image ? { image } : {}) }];
  });
}

/**
 * Checks a details object; anything malformed is dropped rather than published half-built.
 * @param {unknown} data @param {string} gameName @returns {GameDetails}
 */
export function parseDetails(data, gameName) {
  const d = obj(data);
  /** @type {MediaItem[]} */
  const media = list(d.media).flatMap((raw) => {
    const r = obj(raw);
    const src = localPath(r.src);
    if (!src) return [];
    const alt = str(r.alt) ?? `${gameName} gameplay`;
    const caption = str(r.caption);
    if (r.type === 'video') {
      const poster = localPath(r.poster);
      return [{ type: /** @type {const} */ ('video'), src, alt, ...(poster ? { poster } : {}), ...(caption ? { caption } : {}) }];
    }
    return [{ type: /** @type {const} */ ('image'), src, alt, ...(caption ? { caption } : {}) }];
  });
  /** @type {ControlGroup[]} */
  const controls = list(d.controls).flatMap((raw) => {
    const r = obj(raw);
    const device = str(r.device);
    if (!device) return [];
    const items = list(r.items).flatMap((i) => {
      const input = str(obj(i).input);
      const action = str(obj(i).action);
      return input && action ? [{ input, action }] : [];
    });
    const note = str(r.note);
    if (!items.length && !note) return [];
    return [{ device, items, ...(note ? { note } : {}) }];
  });
  /** @type {Update[]} */
  const updates = list(d.updates)
    .flatMap((raw) => {
      const r = obj(raw);
      const date = str(r.date);
      const title = str(r.title);
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) return [];
      return [{ date, title, notes: list(r.notes).flatMap((n) => (str(n) ? [/** @type {string} */ (str(n))] : [])) }];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  return {
    media,
    howToPlay: list(d.howToPlay).flatMap((s) => (str(s) ? [/** @type {string} */ (str(s))] : [])),
    controls,
    modesTitle: str(d.modesTitle) ?? 'Modes',
    modes: cards(d.modes),
    charactersTitle: str(d.charactersTitle) ?? 'Characters',
    characters: cards(d.characters),
    cardMenu: d.cardMenu === true,
    cardsInAbout: d.cardsInAbout === true,
    updates,
  };
}

/**
 * content/games/<id>.json for a game, or null when it has none (submitted games). A file that is not valid JSON fails
 * the build, so a typo never ships a page with its sections silently missing.
 * @param {string} id @param {string} gameName @param {string} [dir]
 * @returns {GameDetails | null}
 */
export function loadDetails(id, gameName, dir = DETAILS_DIR) {
  const file = join(dir, `${id}.json`);
  if (!existsSync(file)) return null;
  try {
    return parseDetails(JSON.parse(readFileSync(file, 'utf8')), gameName);
  } catch (err) {
    throw new Error(`content/games/${id}.json: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---------- HTML ----------

/** "2026-10-29" -> "Oct 29, 2026", without the build machine's time zone moving the day. @param {string} date */
export function updateDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** @param {string} text */
const placeholder = (text) => `<p class="gp-placeholder">${esc(text)}</p>`;

/**
 * Gallery slides and their thumbnail buttons, after the game's own thumbnail (slide 0, rendered by the caller).
 * @param {MediaItem[]} media @returns {{ slides: string[], thumbs: string[] }}
 */
export function mediaHtml(media) {
  const slides = media.map((m, i) => {
    const n = i + 1;
    const body =
      m.type === 'video'
        ? `<video src="${esc(m.src)}"${m.poster ? ` poster="${esc(m.poster)}"` : ''} controls playsinline preload="none" aria-label="${esc(m.alt)}"></video>`
        : `<img src="${esc(m.src)}" alt="${esc(m.alt)}" loading="lazy" decoding="async" />`;
    const caption = m.caption ? `<figcaption>${esc(m.caption)}</figcaption>` : '';
    return `<figure class="gp-slide" id="gp-slide-${n}" hidden>${body}${caption}</figure>`;
  });
  const thumbs = media.map((m, i) => {
    const n = i + 1;
    const label = m.type === 'video' ? `Play video: ${m.alt}` : `Show ${m.alt}`;
    const pic = m.type === 'video' ? (m.poster ? `<img src="${esc(m.poster)}" alt="" loading="lazy" />` : '') : `<img src="${esc(m.src)}" alt="" loading="lazy" />`;
    const badge = m.type === 'video' ? '<span class="gp-thumb-play" aria-hidden="true">▶</span>' : '';
    return `<li><button class="gp-thumb" type="button" aria-controls="gp-slide-${n}" aria-pressed="false" aria-label="${esc(label)}">${pic}${badge}</button></li>`;
  });
  return { slides, thumbs };
}

/** @param {string[]} steps */
export function howToPlayHtml(steps) {
  if (!steps.length) return placeholder('A step-by-step guide is on its way.');
  return `<ol class="gp-steps">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;
}

/** @param {ControlGroup[]} groups */
export function controlsHtml(groups) {
  if (!groups.length) return placeholder('The full list of controls is on its way.');
  return `<div class="gp-controls">${groups
    .map((g) => {
      const rows = g.items.length
        ? `<dl>${g.items.map((i) => `<div><dt><kbd>${esc(i.input)}</kbd></dt><dd>${esc(i.action)}</dd></div>`).join('')}</dl>`
        : '';
      const note = g.note ? `<p class="gp-note">${esc(g.note)}</p>` : '';
      return `<div class="gp-control-group"><h3>${esc(g.device)}</h3>${rows}${note}</div>`;
    })
    .join('')}</div>`;
}

/**
 * A card per mode or character; a missing picture gets the first letter on a coloured tile. As a menu, each card shows
 * only its picture and name and opens to its description on a tap (a native <details>, so it works without script);
 * the page script shows the Open all button that opens or closes every card in the list at once.
 * @param {Card[]} items @param {string} empty @param {boolean} [menu] @param {3 | 4} [level] heading level of each
 *   card's name: 4 when the list sits under a heading inside another section
 */
export function cardsHtml(items, empty, menu = false, level = 3) {
  if (!items.length) return placeholder(empty);
  const h = `h${level}`;
  const art = (/** @type {Card} */ c, /** @type {number} */ i) =>
    c.image
      ? `<img class="gp-card-art" src="${esc(c.image)}" alt="" loading="lazy" decoding="async" />`
      : `<span class="gp-card-art gp-card-letter gp-hue-${i % 4}" aria-hidden="true">${esc([...c.name][0].toUpperCase())}</span>`;
  if (menu) {
    const opens = items.some((c) => c.description);
    const all = opens ? `<button class="btn btn-ghost gp-menu-all" type="button" aria-expanded="false" hidden>Open all</button>` : '';
    return `${all}<ul class="gp-cards gp-menu">${items
      .map((c, i) => {
        const head = `${art(c, i)}<${h}>${esc(c.name)}</${h}>`;
        if (!c.description) return `<li class="gp-card gp-menu-item"><div class="gp-menu-head">${head}</div></li>`;
        return `<li class="gp-menu-row"><details class="gp-card gp-menu-item"><summary class="gp-menu-head">${head}<span class="gp-menu-chev" aria-hidden="true"></span></summary><p>${esc(c.description)}</p></details></li>`;
      })
      .join('')}</ul>`;
  }
  return `<ul class="gp-cards">${items
    .map((c, i) => {
      const desc = c.description ? `<p>${esc(c.description)}</p>` : '';
      return `<li class="gp-card">${art(c, i)}<div><${h}>${esc(c.name)}</${h}>${desc}</div></li>`;
    })
    .join('')}</ul>`;
}

/** @param {Update[]} updates */
export function updatesHtml(updates) {
  if (!updates.length) return placeholder('Update notes are on their way.');
  return `<ol class="gp-updates">${updates
    .map((u) => {
      const notes = u.notes.length ? `<ul>${u.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
      return `<li><time datetime="${esc(u.date)}">${esc(updateDate(u.date))}</time><h3>${esc(u.title)}</h3>${notes}</li>`;
    })
    .join('')}</ol>`;
}
