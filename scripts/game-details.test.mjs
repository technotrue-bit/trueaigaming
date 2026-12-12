// Game preview pages: content/games/<id>.json, the gallery and the About / How to play / Controls / modes /
// characters / What's new sections. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { DETAILS_DIR, loadDetails, parseDetails, updateDate } from './game-details.mjs';
import { gamePageHtml, loadGames } from './seo.mjs';

const base = {
  id: 'demo',
  name: 'Demo',
  description: 'A demo game',
  playUrl: 'https://example.com',
  thumbnail: '/thumbs/demo.png',
  thumbSize: { width: 1280, height: 720 },
  status: 'live',
  author: 'Tester',
};

const empty = parseDetails({}, 'Demo');

test('every content file belongs to a listed game and parses', () => {
  const games = loadGames();
  const ids = new Set(games.map((g) => g.id));
  const files = readdirSync(DETAILS_DIR).filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const id = f.slice(0, -5);
    assert.ok(ids.has(id), `${f} has no game in public/games.json`);
    assert.ok(loadDetails(id, id), f);
  }
});

test('every first-party game has a content file, so its page gets every section', () => {
  for (const g of loadGames()) assert.ok(loadDetails(g.id, g.name), g.id);
});

test('parseDetails drops bad entries instead of publishing them', () => {
  const d = parseDetails(
    {
      media: [{ type: 'image', src: 'https://evil.example/x.png' }, { type: 'image', src: '//evil.example/x.png' }, { type: 'video', src: '/media/demo/a.mp4', poster: 'javascript:alert(1)' }],
      howToPlay: ['Go.', '', 3],
      controls: [{ device: 'Keyboard', items: [{ input: 'W', action: 'Up' }, { input: 'S' }] }, { device: 'Empty', items: [] }],
      modes: [{ name: 'Solo', image: 'https://evil.example/a.png' }, { description: 'no name' }],
      updates: [{ date: '2026-01-02', title: 'Older' }, { date: 'yesterday', title: 'Bad date' }, { date: '2026-03-04', title: 'Newer', notes: ['x', ''] }],
    },
    'Demo',
  );
  assert.deepEqual(d.media, [{ type: 'video', src: '/media/demo/a.mp4', alt: 'Demo gameplay' }]);
  assert.deepEqual(d.howToPlay, ['Go.']);
  assert.deepEqual(d.controls, [{ device: 'Keyboard', items: [{ input: 'W', action: 'Up' }] }]);
  assert.deepEqual(d.modes, [{ name: 'Solo', description: '' }]);
  assert.deepEqual(
    d.updates.map((u) => [u.title, u.notes]),
    [
      ['Newer', ['x']],
      ['Older', []],
    ],
  );
  assert.equal(d.modesTitle, 'Modes');
  assert.equal(d.charactersTitle, 'Characters');
});

test('updateDate keeps the calendar day whatever the time zone', () => {
  assert.equal(updateDate('2026-10-29'), 'Oct 29, 2026');
  assert.equal(updateDate('2026-01-01'), 'Jan 1, 2026');
});

test('a game with a content file gets every section, a tab bar and clear placeholders', () => {
  const html = gamePageHtml(base, empty);
  for (const id of ['about', 'how-to-play', 'controls', 'modes', 'characters', 'updates']) {
    assert.ok(html.includes(`<section class="gp-section" id="${id}">`), id);
    assert.ok(html.includes(`<a href="#${id}">`), id);
  }
  assert.ok(html.includes('<p class="gp-placeholder">The full list of controls is on its way.</p>'));
  assert.ok(html.includes('Gameplay video<br />coming soon'));
  // About falls back to the description when the game has no about text.
  assert.match(html, /<h2>About Demo<\/h2>\s*<p>A demo game\. Free to play/);
});

test('a game without a content file (a submission) shows only About, with no tabs or placeholders', () => {
  const html = gamePageHtml(base, null);
  assert.ok(html.includes('<section class="gp-section" id="about">'));
  assert.ok(!html.includes('gp-tabs'));
  assert.ok(!html.includes('gp-placeholder'));
  assert.ok(!html.includes('gp-thumbs'));
});

test('the gallery starts with the thumbnail, then the content file media, and escapes text', () => {
  const details = parseDetails(
    {
      media: [
        { type: 'image', src: '/media/demo/1.webp', alt: 'A <b>big</b> jump', caption: 'Level 2' },
        { type: 'video', src: '/media/demo/play.mp4', poster: '/media/demo/play.webp', alt: 'Gameplay' },
      ],
    },
    'Demo',
  );
  const html = gamePageHtml(base, details);
  assert.ok(html.includes('<figure class="gp-slide" id="gp-slide-0"><img src="/thumbs/demo.png"'));
  assert.ok(html.includes('<figure class="gp-slide" id="gp-slide-1" hidden><img src="/media/demo/1.webp" alt="A &lt;b&gt;big&lt;/b&gt; jump"'));
  assert.ok(html.includes('<figcaption>Level 2</figcaption>'));
  assert.ok(html.includes('<video src="/media/demo/play.mp4" poster="/media/demo/play.webp" controls playsinline preload="none"'));
  assert.ok(html.includes('aria-controls="gp-slide-0" aria-pressed="true"'));
  assert.ok(html.includes('aria-controls="gp-slide-2" aria-pressed="false" aria-label="Play video: Gameplay"'));
  assert.ok(!html.includes('coming soon'), 'a game with a video gets no video placeholder');
  assert.ok(html.includes('"https://trueaigaming.com/media/demo/1.webp"'), 'screenshots reach the JSON-LD');
});

test('modes, characters, controls and updates render from the content file', () => {
  const details = parseDetails(
    {
      controls: [{ device: 'Keyboard', items: [{ input: 'Space', action: 'Jump' }], note: 'Gamepads work too.' }],
      modesTitle: 'Places to play',
      modes: [{ name: 'Beach', description: 'Sunny.' }],
      charactersTitle: 'Animals',
      characters: [{ name: 'lion', description: 'Rides a quad bike.', image: '/media/demo/lion.webp' }, { name: 'bat' }],
      updates: [{ date: '2026-10-29', title: 'Online matches', notes: ['Room codes.'] }],
    },
    'Demo',
  );
  const html = gamePageHtml(base, details);
  assert.ok(html.includes('<a href="#modes">Places to play</a>'));
  assert.ok(html.includes('<a href="#characters">Animals</a>'));
  assert.ok(html.includes('<dt><kbd>Space</kbd></dt><dd>Jump</dd>'));
  assert.ok(html.includes('<p class="gp-note">Gamepads work too.</p>'));
  assert.ok(html.includes('<img class="gp-card-art" src="/media/demo/lion.webp"'));
  assert.ok(html.includes('<span class="gp-card-art gp-card-letter gp-hue-1" aria-hidden="true">B</span>'));
  assert.ok(html.includes('<time datetime="2026-10-29">Oct 29, 2026</time><h3>Online matches</h3><ul><li>Room codes.</li></ul>'));
});

test('the Play button and facts sit at the top of the page', () => {
  const html = gamePageHtml({ ...base, minPlayers: 1, maxPlayers: 8, online: true, daily: true, cloudSave: true }, empty);
  assert.ok(html.indexOf('gp-play') < html.indexOf('gp-tabs'));
  assert.ok(html.includes('<li>1–8 players</li><li>Free</li><li>Runs in your browser</li><li>Online with friends</li><li>★ Daily challenge</li><li>Saves to your account</li>'));
  assert.ok(html.includes('<p class="gp-by">By Tester</p>'));
});

test('cardMenu shows modes and characters as a tap-to-open menu', () => {
  const details = parseDetails(
    {
      cardMenu: true,
      modes: [{ name: 'Conquest', description: 'Hold <5> points.' }, { name: 'Daily' }],
      characters: [{ name: 'Jet Raven', description: 'A stealth jet.' }],
    },
    'Demo',
  );
  assert.equal(details.cardMenu, true);
  const html = gamePageHtml(base, details);
  assert.ok(html.includes('<ul class="gp-cards gp-menu">'));
  assert.ok(
    html.includes(
      '<details class="gp-card gp-menu-item"><summary class="gp-menu-head"><span class="gp-card-art gp-card-letter gp-hue-0" aria-hidden="true">C</span><h3>Conquest</h3><span class="gp-menu-chev" aria-hidden="true"></span></summary><p>Hold &lt;5&gt; points.</p></details>',
    ),
  );
  assert.ok(html.includes('<li class="gp-card gp-menu-item"><div class="gp-menu-head">'), 'a card with nothing to open is a plain row');
  assert.equal(html.split('class="btn btn-ghost gp-menu-all"').length - 1, 2, 'one Open all button per list');
  assert.ok(html.includes('aria-expanded="false" hidden>Open all</button>'), 'Open all waits for the page script');
  const plain = gamePageHtml(base, parseDetails({ modes: [{ name: 'Beach', description: 'Sunny.' }] }, 'Demo'));
  assert.ok(!plain.includes('gp-menu'), 'without cardMenu the cards stay as they were');
});

test('cardsInAbout tucks modes and characters into About as a teaser', () => {
  const details = parseDetails(
    {
      cardMenu: true,
      cardsInAbout: true,
      modesTitle: 'Modes to play',
      charactersTitle: 'Animals to try',
      modes: [{ name: 'Conquest', description: 'Hold the line.' }],
      characters: [{ name: 'Jet Raven', description: 'A stealth jet.' }],
    },
    'Demo',
  );
  assert.equal(details.cardsInAbout, true);
  const html = gamePageHtml({ ...base, about: 'A game about flags.' }, details);
  const about = html.slice(html.indexOf('<section class="gp-section" id="about">'), html.indexOf('</section>', html.indexOf('id="about"')));
  assert.ok(about.indexOf('<p>A game about flags.</p>') < about.indexOf('<h3>Modes to play</h3>'), 'the teaser follows the About text');
  assert.ok(about.indexOf('<h3>Modes to play</h3>') < about.indexOf('<h3>Animals to try</h3>'));
  assert.ok(about.includes('<h4>Conquest</h4>') && about.includes('<h4>Jet Raven</h4>'), 'card names sit under the subheadings');
  assert.equal(about.split('<details class="gp-drop">').length - 1, 2, 'each list is one dropdown tab, closed at first');
  assert.ok(about.includes('<summary class="gp-drop-head"><h3>Modes to play</h3><span class="gp-drop-count">1</span>'), 'the tab shows the title and a count');
  assert.ok(!html.includes('id="modes"') && !html.includes('id="characters"'), 'no separate modes or characters sections');
  assert.ok(!html.includes('href="#modes"') && !html.includes('href="#characters"'), 'and no tabs for them');
  const noAbout = gamePageHtml(base, details);
  assert.ok(noAbout.includes('id="modes"'), 'with no About text the sections stay where they were');
  const off = gamePageHtml({ ...base, about: 'A game about flags.' }, parseDetails({ modes: [{ name: 'Beach' }] }, 'Demo'));
  assert.ok(off.includes('id="modes"') && off.includes('<h3>Beach</h3>'), 'without cardsInAbout nothing moves');
});
