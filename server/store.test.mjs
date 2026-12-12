// The Supabase store: the query strings it sends. A recording fake client, no network. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './store.mjs';

/** A client whose queries record every call and resolve to `reply`. */
function recordingClient(reply = { data: [], error: null }) {
  const calls = [];
  const builder = new Proxy(
    {},
    {
      get(_target, name) {
        if (name === 'then') return (resolve) => resolve(reply);
        return (...args) => {
          calls.push([name, ...args]);
          return builder;
        };
      },
    },
  );
  return {
    calls,
    client: {
      from: (table) => { calls.push(['from', table]); return builder; },
      rpc: async (fn, args) => { calls.push(['rpc', fn, args]); return reply; },
      auth: { admin: {} },
    },
  };
}

test('listPending embeds the owner profile through the named owner key, not a bare profiles embed', async () => {
  const { client, calls } = recordingClient();
  await createStore(client).listPending();
  const select = calls.find(([name]) => name === 'select');
  assert.equal(select[1], '*, profiles!submissions_owner_id_fkey(handle)');
});

test('updateSubmissionIf filters on the status, and on updated_at only when given', async () => {
  const first = recordingClient({ data: null, error: null });
  assert.equal(await createStore(first.client).updateSubmissionIf('id-1', { status: 'pending' }, { status: 'approved' }), null);
  assert.deepEqual(first.calls.filter(([name]) => name === 'eq'), [['eq', 'id', 'id-1'], ['eq', 'status', 'pending']]);

  const second = recordingClient({ data: null, error: null });
  await createStore(second.client).updateSubmissionIf('id-1', { status: 'pending', updatedAt: '2026-10-21T10:00:00.123456+00:00' }, { status: 'approved' });
  assert.deepEqual(second.calls.filter(([name]) => name === 'eq'), [
    ['eq', 'id', 'id-1'],
    ['eq', 'status', 'pending'],
    ['eq', 'updated_at', '2026-10-21T10:00:00.123456+00:00'],
  ]);
});

test('takeRateLimit calls take_rate_limit with the user, action, limit and window, and returns the wait', async () => {
  const { client, calls } = recordingClient({ data: 0, error: null });
  assert.equal(await createStore(client).takeRateLimit('user-1', 'handle', 10, 86400), 0);
  assert.deepEqual(calls, [['rpc', 'take_rate_limit', { p_user: 'user-1', p_action: 'handle', p_max: 10, p_window_seconds: 86400 }]]);

  const refused = recordingClient({ data: 120, error: null });
  assert.equal(await createStore(refused.client).takeRateLimit('user-1', 'handle', 10, 86400), 120);
});

test('takeRateLimit throws on a database error, keeping its code, and on a reply that is not a whole number', async () => {
  const failed = recordingClient({ data: null, error: { message: 'Could not find the function', code: 'PGRST202' } });
  await assert.rejects(createStore(failed.client).takeRateLimit('user-1', 'handle', 10, 86400), { code: 'PGRST202' });

  const odd = recordingClient({ data: null, error: null });
  await assert.rejects(createStore(odd.client).takeRateLimit('user-1', 'handle', 10, 86400), /no number/);
});
