// Public player stats (server/stats.mjs). In-memory store only. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from './test-store.mjs';
import { publicStats } from './stats.mjs';

const NOW = new Date('2026-12-13T10:00:00Z');

function seeded(showStats) {
  return createTestStore({
    profiles: [
      { id: 'user-1', handle: 'ada', display_name: 'Ada', ...(showStats === undefined ? {} : { show_stats: showStats }) },
      { id: 'user-2', handle: 'bob' },
    ],
    gameSaves: [
      { user_id: 'user-1', game_id: 'flag-catch', data: { dev: { phone1: { points: 1200, played: 40, wins: 22 } }, daily: { last: '2026-12-12', streak: 3, best: 5 } } },
      { user_id: 'user-2', game_id: 'flag-catch', data: { dev: { other: { points: 9, played: 1, wins: 0 } } } },
    ],
    playTime: [
      { user_id: 'user-1', game_id: 'flag-catch', seconds: 5400 },
      { user_id: 'user-2', game_id: 'super-star-party', seconds: 60 },
    ],
  });
}

test('a player with stats on gets the summary of their own rows only', async () => {
  const result = await publicStats(seeded(true), 'ada', NOW);
  assert.equal(result.ok, true);
  assert.equal(result.value.hidden, false);
  const { stats } = result.value;
  assert.equal(stats.seconds, 5400);
  assert.equal(stats.flagPop.points, 1200);
  assert.equal(stats.flagPop.wins, 22);
  assert.deepEqual(stats.daily, { current: 3, best: 5 });
  assert.ok(stats.badges.find((b) => b.id === 'hour-1').earned);
});

test('stats are on when the column is missing (before the migration runs)', async () => {
  const result = await publicStats(seeded(undefined), 'ada', NOW);
  assert.equal(result.value.hidden, false);
});

test('a player who turned stats off gets hidden and nothing else', async () => {
  const result = await publicStats(seeded(false), 'ada', NOW);
  assert.deepEqual(result, { ok: true, value: { hidden: true } });
});

test('the reply never holds the account id, device ids or the save', async () => {
  const out = JSON.stringify(await publicStats(seeded(true), 'ada', NOW));
  for (const secret of ['user-1', 'phone1', '"dev"']) assert.ok(!out.includes(secret), secret);
});

test('handles are matched as the profile page matches them: trimmed and lower-cased', async () => {
  const result = await publicStats(seeded(true), ' ADA ', NOW);
  assert.equal(result.ok, true);
});

test('an unknown, malformed or reserved handle is 404', async () => {
  for (const handle of ['nobody', '', 'a', '../etc', 'admin', undefined, 42]) {
    assert.deepEqual(await publicStats(seeded(true), handle, NOW), { ok: false, status: 404, error: 'No player with that handle' });
  }
});

test('a player with no saves or play time gets zeros and locked badges', async () => {
  const store = createTestStore({ profiles: [{ id: 'user-3', handle: 'cy' + 'd' }] });
  const result = await publicStats(store, 'cyd', NOW);
  assert.equal(result.value.stats.seconds, 0);
  assert.equal(result.value.stats.flagPop, null);
  assert.ok(result.value.stats.badges.every((b) => !b.earned));
});
