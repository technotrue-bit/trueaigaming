// The history entry for a game playing full screen from its card (src/shared/dock-entry.mjs). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDockEntry, LOOK_EVERY_MS } from '../src/shared/dock-entry.mjs';

/**
 * Safari's history, as far as Back goes: an entry a page adds while it hasn't just been touched is hidden, and Back for
 * the visitor (the back button, the edge swipe) is worked out as in WebKit's
 * WebBackForwardList::itemStartingAtIndexSkippingItemsAddedByJSWithoutUserGesture.
 */
function safari(pages) {
  const items = pages.map((page) => ({ page, hidden: false }));
  let at = items.length - 1;
  return {
    push(page, touched) {
      items.length = at + 1;
      items.push({ page, hidden: !touched });
      at = items.length - 1;
    },
    /** Where the visitor's Back lands, or null if it can't go back. */
    back() {
      if (at === 0) return null;
      let i = at - 1;
      // Back from an entry that isn't hidden is plain Back.
      if (!items[at].hidden) return items[(at = i)].page;
      // Hidden all the way back: nowhere to go.
      for (let j = i; items[j].hidden; j--) if (j === 0) return null;
      while (items[i].hidden) i--;
      // Skip the entry the visitor thinks they're on, unless it's the first.
      if (i > 0) i--;
      return items[(at = i)].page;
    },
  };
}

function rig({ touched = false } = {}) {
  const looks = new Map();
  let id = 0;
  const added = [];
  const entry = createDockEntry({
    touched: () => touched,
    add: () => added.push('dock'),
    every: (look, ms) => {
      assert.equal(ms, LOOK_EVERY_MS);
      looks.set(++id, look);
      return id;
    },
    stop: (n) => looks.delete(n),
  });
  return {
    entry,
    added,
    looks,
    touch: () => (touched = true),
    tick: () => [...looks.values()].forEach((look) => look()),
  };
}

test('an entry added by the swipe itself sends Back past the game page (the bug)', () => {
  const history = safari(['home', 'game']);
  history.push('game + full screen', false);
  assert.equal(history.back(), 'home');
});

test('an entry added just after a touch: Back puts the game back in its card', () => {
  const history = safari(['home', 'game']);
  history.push('game + full screen', true);
  assert.equal(history.back(), 'game');
  assert.equal(history.back(), 'home');
});

test('after a swipe, the entry waits for the first touch', () => {
  const { entry, added, touch, tick } = rig();
  entry.open();
  assert.deepEqual(added, []);
  assert.equal(entry.waiting, true);
  tick();
  tick();
  assert.deepEqual(added, []);
  touch();
  tick();
  assert.deepEqual(added, ['dock']);
  assert.equal(entry.waiting, false);
  tick();
  assert.deepEqual(added, ['dock'], 'added once');
});

test('a page touched just now gets its entry at once', () => {
  const { entry, added, looks } = rig({ touched: true });
  entry.open();
  assert.deepEqual(added, ['dock']);
  assert.equal(looks.size, 0);
  assert.equal(entry.waiting, false);
});

test('back in the card before any touch: no entry comes later', () => {
  const { entry, added, looks, touch, tick } = rig();
  entry.open();
  entry.cancel();
  touch();
  tick();
  assert.deepEqual(added, []);
  assert.equal(looks.size, 0);
  assert.equal(entry.waiting, false);
});

test('swiping in again restarts the wait with a single look', () => {
  const { entry, added, looks, touch, tick } = rig();
  entry.open();
  entry.open();
  assert.equal(looks.size, 1);
  touch();
  tick();
  assert.deepEqual(added, ['dock']);
});

test('with the wait, Safari Back from the game lands on its card', () => {
  const history = safari(['home', 'game']);
  let touched = false;
  const looks = new Set();
  const entry = createDockEntry({
    touched: () => touched,
    add: () => history.push('game + full screen', touched),
    every: (look) => (looks.add(look), looks.size),
    stop: () => looks.clear(),
  });
  entry.open();
  touched = true; // a tap in the game
  looks.forEach((look) => look());
  assert.equal(history.back(), 'game');
});
