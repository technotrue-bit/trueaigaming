// The play page's play-time clock (src/shared/play-clock.mjs). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayClock } from '../src/shared/play-clock.mjs';

function rig({ fail = false } = {}) {
  let t = 0;
  const sent = [];
  const clock = createPlayClock({
    now: () => t,
    send: async (s) => {
      if (fail) throw new Error('offline');
      sent.push(s);
    },
  });
  return { clock, sent, advance: (sec) => (t += sec * 1000), fail: (v) => (fail = v) };
}

test('counts only while running', async () => {
  const { clock, advance } = rig();
  advance(30);
  assert.equal(clock.held, 0);
  clock.set(true);
  advance(20);
  clock.set(false);
  advance(100);
  assert.equal(clock.held, 20);
});

test('tick sends once a minute is counted, and keeps the rest', async () => {
  const { clock, sent, advance } = rig();
  clock.set(true);
  advance(59);
  await clock.tick();
  assert.deepEqual(sent, []);
  advance(5);
  await clock.tick();
  assert.deepEqual(sent, [64]);
  assert.equal(clock.held, 0);
});

test('flush sends what is left, but not a few seconds', async () => {
  const { clock, sent, advance } = rig();
  clock.set(true);
  advance(3);
  await clock.flush();
  assert.deepEqual(sent, []);
  advance(10);
  await clock.flush();
  assert.deepEqual(sent, [13]);
});

test('a failed send keeps its seconds for the next one', async () => {
  const r = rig({ fail: true });
  r.clock.set(true);
  r.advance(70);
  await r.clock.tick();
  assert.equal(r.clock.held, 70);
  r.fail(false);
  r.advance(10);
  await r.clock.tick();
  assert.deepEqual(r.sent, [80]);
});

test('held time is capped, so a long offline spell cannot pile up', async () => {
  const r = rig({ fail: true });
  r.clock.set(true);
  r.advance(5000);
  assert.equal(r.clock.held, 600);
});

test('setting running twice does not restart the count', async () => {
  const { clock, advance } = rig();
  clock.set(true);
  advance(10);
  clock.set(true);
  advance(10);
  assert.equal(clock.held, 20);
});
