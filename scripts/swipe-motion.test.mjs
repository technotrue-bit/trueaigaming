// The swipe physics for game pages (src/shared/swipe-motion.mjs). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVelocity, frames, project, rubberBand, settleTarget, spring } from '../src/shared/swipe-motion.mjs';

const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

for (const damping of [0.7, 1, 1.4]) {
  test(`a spring (damping ${damping}) starts where it is, at the finger's speed, and ends at its target`, () => {
    const s = spring({ from: 0.3, to: 1, velocity: 2.5, response: 0.4, damping });
    near(s.at(0), 0.3, 1e-9);
    near(s.speedAt(0), 2.5, 1e-6);
    // The speed it reports is the rate its value changes.
    for (const t of [0.01, 0.05, 0.12, 0.2]) near((s.at(t + 1e-5) - s.at(t - 1e-5)) / 2e-5, s.speedAt(t), 1e-3);
    assert.ok(s.duration > 0.1 && s.duration < 1.5, `duration ${s.duration}`);
    assert.equal(s.at(s.duration), 1);
    assert.equal(s.at(s.duration + 1), 1);
    assert.equal(s.speedAt(s.duration), 0);
    near(s.at(s.duration - 1 / 240), 1, 0.002);
  });
}

test('a spring without bounce never passes its target when let go still', () => {
  const s = spring({ from: 0, to: 1, response: 0.35, damping: 1 });
  for (let t = 0; t <= s.duration; t += 1 / 240) assert.ok(s.at(t) <= 1 + 1e-9, `${s.at(t)} at ${t}`);
});

test('a bouncy spring goes a little past its target and comes back', () => {
  const s = spring({ from: 1, to: 0, response: 0.4, damping: 0.75 });
  let lowest = Infinity;
  for (let t = 0; t <= s.duration; t += 1 / 240) lowest = Math.min(lowest, s.at(t));
  assert.ok(lowest < -0.005 && lowest > -0.1, `lowest ${lowest}`);
});

test('a flick toward the target gets there sooner than letting go still', () => {
  const still = spring({ from: 0.4, to: 1, velocity: 0, response: 0.4 });
  const flick = spring({ from: 0.4, to: 1, velocity: 6, response: 0.4 });
  const halfway = (s) => {
    for (let t = 0; t < s.duration; t += 1 / 240) if (s.at(t) >= 0.7) return t;
    return s.duration;
  };
  assert.ok(halfway(flick) < halfway(still) * 0.7, `${halfway(flick)} vs ${halfway(still)}`);
});

test('a spring already at rest has nothing to play', () => {
  const s = spring({ from: 1, to: 1 });
  assert.equal(s.duration, 0);
  assert.equal(s.at(0), 1);
  assert.deepEqual(frames(s), [
    { offset: 0, value: 1 },
    { offset: 1, value: 1 },
  ]);
});

test('frames run from the start to exactly the target, evenly spaced', () => {
  const s = spring({ from: 0.2, to: 0, velocity: -1, response: 0.3 });
  const f = frames(s, 60);
  assert.equal(f[0].offset, 0);
  near(f[0].value, 0.2, 1e-9);
  assert.equal(f.at(-1).offset, 1);
  assert.equal(f.at(-1).value, 0);
  assert.ok(f.length >= Math.ceil(s.duration * 60));
  for (let i = 1; i < f.length; i++) near(f[i].offset - f[i - 1].offset, 1 / (f.length - 1), 1e-9);
});

test('a flick carries a swipe further than a slow drag let go at the same place', () => {
  assert.equal(project(0.3, 0), 0.3);
  assert.ok(project(0.3, 3) > 0.5);
  assert.ok(project(0.7, -3) < 0.5);
});

test('a flick goes the way it was flicked; otherwise where the throw carries it', () => {
  // Short, quick flicks open (or close) however short they are...
  assert.equal(settleTarget(0.15, 3, 0.15), 1);
  assert.equal(settleTarget(0.85, -3, 0.15), 0);
  // ...even against where they are, when they're thrown back the other way.
  assert.equal(settleTarget(0.7, -2, 0.3), 0);
  assert.equal(settleTarget(0.3, 2, 0.3), 1);
  // A twitch isn't a flick: it only goes as far as its throw carries it.
  assert.equal(settleTarget(0.03, 1.5, 0.03), 0);
  assert.equal(settleTarget(0.1, 1.5, 0.1), 1);
  // Let go still: halfway decides.
  assert.equal(settleTarget(0.3, 0, 0.3), 0);
  assert.equal(settleTarget(0.6, 0, 0.6), 1);
  assert.equal(settleTarget(0.6, 0, 0.4), 1);
  // Let go drifting slowly: the drift counts a little.
  assert.equal(settleTarget(0.45, 0.5, 0.45), 1);
  assert.equal(settleTarget(0.55, -0.5, 0.45), 0);
});

test("the finger's speed comes from its last moves and drops to nothing after a pause", () => {
  const v = createVelocity(100);
  assert.equal(v.speed(0), 0);
  for (let t = 0; t <= 200; t += 16) v.add(t * 0.5, t); // 0.5 px per ms
  near(v.speed(192), 500, 1);
  // Held still for a moment before letting go: no throw.
  assert.equal(v.speed(400), 0);
  v.reset();
  assert.equal(v.speed(400), 0);
});

test('a finger reported only now and then still has its speed', () => {
  const v = createVelocity(100);
  // 18 px every 50 ms (360 px/s), let go right after the last report.
  for (let i = 0; i <= 5; i++) v.add(i * 18, i * 50);
  v.add(90, 252);
  near(v.speed(252), 353, 10);
});

test('a finger that pauses before letting go throws less', () => {
  const v = createVelocity(100);
  for (let t = 0; t <= 200; t += 16) v.add(t * 0.5, t);
  const x = 192 * 0.5;
  v.add(x, 250); // let go 58 ms after it stopped
  const s = v.speed(250);
  assert.ok(s > 100 && s < 300, String(s));
});

test('pulling past an end gives less and less, up to a limit', () => {
  assert.equal(rubberBand(0, 30), 0);
  assert.equal(rubberBand(-5, 30), 0);
  const a = rubberBand(20, 30);
  const b = rubberBand(200, 30);
  assert.ok(a > 0 && a < 20);
  assert.ok(b > a && b < 30);
});
