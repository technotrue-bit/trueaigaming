# Game page content

Each file here, `<game id>.json`, fills in a game's page at `/games/<id>/`: the gallery, How to play, Controls,
modes, characters and What's new. The id must match the game's `id` in `public/games.json`. The build reads these
files (`scripts/game-details.mjs`); none of it goes into the `games.json` the browser loads.

A game with a file gets every section. A section left empty shows a short "on its way" line, and a gallery with no
video shows a "Gameplay video coming soon" tile, so it's clear what is still to come. A game without a file (a
community submission) shows only its picture and About.

```jsonc
{
  // Screenshots, GIFs (type "image") and gameplay clips (type "video", MP4 or WebM). Files go in public/media/<id>/.
  // They play after the game's own thumbnail, which is always first.
  "media": [
    { "type": "image", "src": "/media/flag-catch/lava-island.webp", "alt": "A lion on a quad bike on the lava island", "caption": "Lava island" },
    { "type": "video", "src": "/media/flag-catch/gameplay.mp4", "poster": "/media/flag-catch/gameplay.webp", "alt": "Flag Catch gameplay" }
  ],
  "howToPlay": ["First step.", "Second step."],
  // One group per device. "note" is optional.
  "controls": [{ "device": "Keyboard", "items": [{ "input": "WASD", "action": "Move" }], "note": "Optional line under the list." }],
  "modesTitle": "Modes",           // optional heading, e.g. "Places to play"
  "modes": [{ "name": "Hoard", "description": "Play to a points target.", "image": "/media/flag-catch/hoard.webp" }],
  "cardMenu": true,                // optional: show modes and characters as a tap-to-open menu (names only until tapped)
  "cardsInAbout": true,            // optional: put modes and characters inside About, under its text, as a teaser (no separate sections)
  "charactersTitle": "Characters", // optional heading, e.g. "Animals"
  "characters": [{ "name": "Lion", "description": "Rides a quad bike.", "image": "/media/flag-catch/lion.webp" }],
  // Newest first on the page, whatever the order here. Dates are YYYY-MM-DD.
  "updates": [{ "date": "2026-10-29", "title": "Online matches", "notes": ["Play with up to 7 friends."] }]
}
```

Images must be files on this site (paths starting with `/`). A square image around 256×256 works best for modes and
characters; without one, the card shows the first letter of the name on a coloured tile. Keep videos short (10–30
seconds) and under about 8 MB.
