// In-game achievement pop-ups (src/shared/achievements.mjs). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAchievementWatcher, popUps, readSeen, rememberSeen, seenKey } from '../src/shared/achievements.mjs';

const today = () => '2026-12-13';
const flagPop = (played, wins, extra = {}) => ({ dev: { phone1: { points: played * 10, played, wins } }, ...extra });

/** A Storage stand-in. */
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), m };
}

test('a first match and a first win pop up the moment the save says so', () => {
  const w = createAchievementWatcher({ game: 'flag-catch', saves: [], playTime: [], today });
  assert.deepEqual(w.save(flagPop(0, 0)), []);
  assert.deepEqual(w.save(flagPop(1, 0)).map((b) => b.id), ['first-match']);
  assert.deepEqual(w.save(flagPop(2, 1)).map((b) => b.id), ['first-win']);
});

test('badges earned before the game started are never announced', () => {
  const w = createAchievementWatcher({ game: 'flag-catch', saves: [{ game_id: 'flag-catch', data: flagPop(5, 3) }], playTime: [], today });
  assert.deepEqual(w.save(flagPop(6, 4)), []);
  assert.deepEqual(w.save(flagPop(50, 10)).map((b) => b.id), ['regular']);
});

test('a badge is announced once, even when a later save goes back down (another device, an older copy)', () => {
  const w = createAchievementWatcher({ game: 'flag-catch', saves: [], playTime: [], today });
  assert.equal(w.save(flagPop(1, 1)).length, 2);
  assert.deepEqual(w.save(flagPop(0, 0)), []);
  assert.deepEqual(w.save(flagPop(1, 1)), []);
});

test('badges this device announced before are not announced again', () => {
  const w = createAchievementWatcher({ game: 'flag-catch', saves: [], playTime: [], seen: ['first-match'], today });
  assert.deepEqual(w.save(flagPop(1, 1)).map((b) => b.id), ['first-win']);
});

test('play time adds to the account and pops up Settling in at the hour', () => {
  const w = createAchievementWatcher({ game: 'super-star-party', saves: [], playTime: [{ game_id: 'super-star-party', seconds: 3500 }], today });
  assert.deepEqual(w.played(60), []);
  assert.deepEqual(w.played(100).map((b) => b.id), ['hour-1']);
  assert.deepEqual(w.played(200), []);
});

test('Explorer pops up once a minute is played in a second game', () => {
  const w = createAchievementWatcher({ game: 'super-star-party', saves: [], playTime: [{ game_id: 'flag-catch', seconds: 120 }], today });
  assert.deepEqual(w.played(59), []);
  assert.deepEqual(w.played(60).map((b) => b.id), ['explorer']);
});

test('without the account play time, play time badges never pop up', () => {
  const w = createAchievementWatcher({ game: 'flag-catch', saves: [], playTime: null, today });
  assert.deepEqual(w.played(4000), []);
  assert.deepEqual(w.save(flagPop(1, 0)).map((b) => b.id), ['first-match']);
});

test('the clock only moves forward', () => {
  const w = createAchievementWatcher({ game: 'super-star-party', saves: [], playTime: [{ game_id: 'super-star-party', seconds: 3590 }], today });
  assert.deepEqual(w.played(Number.NaN), []);
  assert.deepEqual(w.played(-50), []);
  assert.equal(w.played(10).length, 1);
});

test('many at once shows three and counts the rest', () => {
  const w = createAchievementWatcher({ game: 'flag-catch', saves: [], playTime: [], today });
  const got = w.save(flagPop(120, 110, { stars: { home: 7, reef: 7, frost: 7, lava: 7 } }));
  assert.ok(got.length > 3);
  const { shown, more } = popUps(got);
  assert.equal(shown.length, 3);
  assert.equal(more, got.length - 3);
});

test('the device list is per account, merges tabs, and shrugs off junk', () => {
  const s = memoryStorage();
  rememberSeen(s, 'u1', ['first-match']);
  rememberSeen(s, 'u1', ['first-win', 'first-match']);
  assert.deepEqual(readSeen(s, 'u1'), ['first-match', 'first-win']);
  assert.deepEqual(readSeen(s, 'u2'), []);
  s.setItem(seenKey('u3'), '{not json');
  assert.deepEqual(readSeen(s, 'u3'), []);
  s.setItem(seenKey('u4'), JSON.stringify(['ok', 7, '<b>', 'also-ok']));
  assert.deepEqual(readSeen(s, 'u4'), ['ok', 'also-ok']);
  assert.deepEqual(readSeen(null, 'u1'), []);
});
