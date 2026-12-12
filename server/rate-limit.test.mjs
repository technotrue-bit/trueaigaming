// Per-account rate limits: takeSlot with the in-memory store, and what it does when the database function is missing.
// Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from './test-store.mjs';
import { LIMITS, retryAfterHeader, takeSlot } from './rate-limit.mjs';

test('every action has a positive limit and window, and a message to show', () => {
  for (const [action, limit] of Object.entries(LIMITS)) {
    assert.ok(Number.isInteger(limit.max) && limit.max > 0, action);
    assert.ok(Number.isInteger(limit.windowSeconds) && limit.windowSeconds > 0, action);
    assert.ok(limit.error.length > 0, action);
  }
});

test('takeSlot allows the limit, then refuses with 429 and the seconds to wait', async () => {
  const store = createTestStore();
  for (let i = 0; i < LIMITS.handle.max; i++) assert.deepEqual(await takeSlot(store, 'user-1', 'handle'), { ok: true });
  const refused = await takeSlot(store, 'user-1', 'handle');
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 429);
  assert.equal(refused.error, LIMITS.handle.error);
  assert.ok(refused.retryAfter > 0 && refused.retryAfter <= LIMITS.handle.windowSeconds);
});

test('takeSlot counts each account and each action on its own', async () => {
  const store = createTestStore();
  for (let i = 0; i < LIMITS.handle.max; i++) await takeSlot(store, 'user-1', 'handle');
  assert.equal((await takeSlot(store, 'user-1', 'handle')).ok, false);
  assert.deepEqual(await takeSlot(store, 'user-2', 'handle'), { ok: true });
  assert.deepEqual(await takeSlot(store, 'user-1', 'thumbnail'), { ok: true });
});

test('takeSlot asks the store with the action limit and window', async () => {
  const calls = [];
  const store = { takeRateLimit: async (...args) => { calls.push(args); return 0; } };
  await takeSlot(store, 'user-1', 'thumbnail');
  assert.deepEqual(calls, [['user-1', 'thumbnail', LIMITS.thumbnail.max, LIMITS.thumbnail.windowSeconds]]);
});

test('takeSlot allows the use and logs when the database function is missing (migration not run yet)', async () => {
  const store = createTestStore({ failures: { takeRateLimit: Object.assign(new Error('Could not find the function'), { code: 'PGRST202' }) } });
  const logged = [];
  assert.deepEqual(await takeSlot(store, 'user-1', 'thumbnail', { log: (m) => logged.push(m) }), { ok: true });
  assert.equal(logged.length, 1);
  assert.match(logged[0], /0003_rate_limits\.sql/);
});

test('takeSlot throws on any other database failure, so an outage never turns the limit off', async () => {
  const store = createTestStore({ failures: { takeRateLimit: Object.assign(new Error('connection refused'), { code: '08006' }) } });
  await assert.rejects(takeSlot(store, 'user-1', 'thumbnail', { log: () => {} }), /connection refused/);
});

test('retryAfterHeader gives Retry-After only for a refused slot', () => {
  assert.deepEqual(retryAfterHeader({ ok: false, status: 429, error: 'x', retryAfter: 42 }), { 'Retry-After': '42' });
  assert.deepEqual(retryAfterHeader({ ok: true }), {});
  assert.deepEqual(retryAfterHeader({ ok: false, status: 400, error: 'x' }), {});
});
