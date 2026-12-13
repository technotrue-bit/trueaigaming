// Player stats and badges from account rows (src/shared/player-stats.mjs). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FLAG_POP_WORLDS, MAX_STARS, PLAY_TIME_GAMES, badges, flagPopStats, formatPlayTime, streakStands, summarize } from '../src/shared/player-stats.mjs';

/** A Flag Pop save as the game writes it today: two devices, best scores, stars, a daily run and mastery. */
const save = {
  points: 1300,
  played: 60,
  wins: 31,
  best: { home: 420, reef: 515, frost: 90 },
  extra: [],
  dev: { phone1: { points: 1000, played: 50, wins: 25 }, laptop2: { points: 300, played: 10, wins: 6 } },
  daily: { last: '2026-12-12', streak: 4, best: 9 },
  mx: { phone1: { lion: 2000, wolf: 100 }, laptop2: { lion: 600, raven: 6500 } },
  stars: { home: 7, reef: 3, frost: 1 },
};

test('Flag Pop totals add up the device tallies, as the game does', () => {
  const s = flagPopStats(save);
  assert.equal(s.points, 1300);
  assert.equal(s.played, 60);
  assert.equal(s.wins, 31);
});

test('best score is the highest over every world, with its world', () => {
  const s = flagPopStats(save);
  assert.equal(s.bestScore, 515);
  assert.equal(s.bestWorld, 'reef');
});

test('stars count each bit, and mastery adds up across devices', () => {
  const s = flagPopStats(save);
  assert.equal(s.stars, 3 + 2 + 1);
  // raven: 6500 → level 7; lion: 2600 → level 5. The top animal is the one with the most points.
  assert.deepEqual(s.topAnimal, { animal: 'raven', level: 7 });
  assert.equal(s.mastered, 1);
});

test('a save from before device tallies keeps its top-level totals', () => {
  const s = flagPopStats({ points: 250, played: 7, wins: 2 });
  assert.deepEqual([s.points, s.played, s.wins], [250, 7, 2]);
});

test('junk, missing and hostile fields give zeros, never an error', () => {
  for (const raw of [null, undefined, 'x', 42, [], {}, { dev: 'x', best: [1], stars: null, mx: 5, daily: [] }]) {
    const s = flagPopStats(raw);
    assert.deepEqual([s.points, s.played, s.wins, s.bestScore, s.stars, s.mastered], [0, 0, 0, 0, 0, 0]);
    assert.equal(s.topAnimal, null);
  }
  const s = flagPopStats({
    dev: { constructor: { points: 999 }, a: { points: -5, played: Infinity, wins: '3' } },
    best: { __proto__: 1, 'Bad Key': 50 },
    stars: { home: 255, nowhere: 7 },
    daily: { last: 'yesterday', streak: 5, best: 2 },
  });
  assert.deepEqual([s.points, s.played, s.wins, s.bestScore], [0, 0, 0, 0]);
  assert.equal(s.stars, 3);
  assert.deepEqual(s.daily, { streak: 0, best: 2, last: '' });
});

test('the summary never carries the save or device ids', () => {
  const out = JSON.stringify(summarize({ saves: [{ game_id: 'flag-catch', data: save }], playTime: [], today: '2026-12-13' }));
  assert.ok(!out.includes('phone1'));
  assert.ok(!out.includes('laptop2'));
});

test('a daily run stands until its last day is more than two days back', () => {
  assert.equal(streakStands('2026-12-13', '2026-12-13'), true);
  assert.equal(streakStands('2026-12-12', '2026-12-13'), true);
  assert.equal(streakStands('2026-12-11', '2026-12-13'), true);
  assert.equal(streakStands('2026-12-10', '2026-12-13'), false);
  assert.equal(streakStands('2026-02-28', '2026-03-02'), true);
  assert.equal(streakStands('', '2026-12-13'), false);
});

test('summarize: current streak drops to 0 once the run lapses, the best stays', () => {
  const rows = { saves: [{ game_id: 'flag-catch', data: save }], playTime: [] };
  assert.deepEqual(summarize({ ...rows, today: '2026-12-13' }).daily, { current: 4, best: 9 });
  assert.deepEqual(summarize({ ...rows, today: '2026-12-20' }).daily, { current: 0, best: 9 });
});

test('summarize: play time adds up listed games only, most played first', () => {
  const s = summarize({
    saves: [],
    playTime: [
      { game_id: 'flag-catch', seconds: 600 },
      { game_id: 'super-star-party', seconds: 1800 },
      { game_id: 'squishy-closet', seconds: 9999 },
      { game_id: 'flag-catch-2', seconds: -4 },
    ],
    today: '2026-12-13',
  });
  assert.equal(s.seconds, 2400);
  assert.deepEqual(s.games, [
    { game: 'super-star-party', seconds: 1800 },
    { game: 'flag-catch', seconds: 600 },
  ]);
  assert.equal(s.flagPop, null);
});

test('badges: earned ones say so, the rest show progress capped at the goal', () => {
  const s = summarize({ saves: [{ game_id: 'flag-catch', data: save }], playTime: [{ game_id: 'super-star-party', seconds: 3600 }], today: '2026-12-13' });
  const by = Object.fromEntries(s.badges.map((b) => [b.id, b]));
  assert.equal(by['first-match'].earned, true);
  assert.equal(by['regular'].earned, true);
  assert.deepEqual([by['regular'].have, by['regular'].goal], [50, 50]);
  assert.equal(by['champion'].earned, false);
  assert.deepEqual([by['champion'].have, by['champion'].goal], [31, 100]);
  assert.equal(by['daily-7'].earned, true);
  assert.equal(by['daily-30'].earned, false);
  assert.equal(by['master'].earned, true);
  assert.equal(by['hour-1'].earned, true);
  assert.equal(by['hours-10'].earned, false);
  // Flag Pop matches count as playing it, so Flag Pop plus an hour of Super Star Party makes two games.
  assert.equal(by['explorer'].earned, true);
});

test('badges: a new player has every badge locked at 0', () => {
  const list = badges({ flagPop: null, seconds: 0, gamesPlayed: 0 });
  assert.ok(list.length >= 10);
  assert.ok(list.every((b) => !b.earned && b.have === 0 && b.goal > 0));
  assert.equal(new Set(list.map((b) => b.id)).size, list.length);
});

test('MAX_STARS is three per world', () => {
  assert.equal(MAX_STARS, Object.keys(FLAG_POP_WORLDS).length * 3);
});

test('formatPlayTime reads at a glance', () => {
  assert.equal(formatPlayTime(0), '0 min');
  assert.equal(formatPlayTime(59), '0 min');
  assert.equal(formatPlayTime(45 * 60), '45 min');
  assert.equal(formatPlayTime(3 * 3600), '3 h');
  assert.equal(formatPlayTime(3 * 3600 + 20 * 60), '3 h 20 min');
  assert.equal(formatPlayTime(120 * 3600 + 5 * 60), '120 h');
});

test('the play-time game list matches the database check', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0006_player_stats.sql', import.meta.url), 'utf8');
  const match = /constraint play_time_game check \(game_id in \(([^)]*)\)\)/.exec(sql);
  assert.ok(match, 'play_time_game check not found');
  const listed = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(listed, PLAY_TIME_GAMES);
  assert.ok(!listed.includes('squishy-closet'));
});
