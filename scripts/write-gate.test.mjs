// The live preview's hold on saves (src/shared/write-gate.mjs) and fresh device-copy writes. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWriteGate } from '../src/shared/write-gate.mjs';
import { applyPut, putNow, readCopy, writeCopy } from '../src/shared/device-copy.mjs';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

test('a preload writes nothing until Play, then the held saves go through in order', () => {
  const gate = createWriteGate(false);
  const done = [];
  gate.run(() => done.push(1));
  gate.run(() => done.push(2));
  assert.deepEqual(done, []);
  gate.open();
  assert.deepEqual(done, [1, 2]);
  gate.run(() => done.push(3));
  assert.deepEqual(done, [1, 2, 3]);
  gate.open();
  assert.deepEqual(done, [1, 2, 3]);
});

test('a normal visit writes at once', () => {
  const gate = createWriteGate(true);
  let n = 0;
  gate.run(() => n++);
  assert.equal(n, 1);
});

test('two play pages for one game never put back each other\'s older values', () => {
  const s = memoryStorage();
  writeCopy(s, 'flag-catch', { 'flagcatch.progress': '{"points":5}' });
  // Page A (an old preview) read its copy first; page B then saved new points.
  const staleA = readCopy(s, 'flag-catch');
  putNow(s, 'flag-catch', 'flagcatch.progress', '{"points":900}');
  // A writes another key. Writing its old copy back would have lost the 900 points.
  assert.equal(writeCopy(s, 'flag-catch', applyPut(staleA, 'flagcatch.animal', 'croc')), true);
  assert.equal(readCopy(s, 'flag-catch')['flagcatch.progress'], '{"points":5}', 'the old way loses points');
  putNow(s, 'flag-catch', 'flagcatch.progress', '{"points":900}');
  assert.ok(putNow(s, 'flag-catch', 'flagcatch.animal', 'fox'));
  assert.deepEqual(readCopy(s, 'flag-catch'), { 'flagcatch.progress': '{"points":900}', 'flagcatch.animal': 'fox' });
});
