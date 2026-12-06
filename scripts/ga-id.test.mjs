// GA4 measurement ID: one module, no copied G- literals. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { GA_ID } from '../src/shared/ga-id.mjs';

const SOURCE = 'src/shared/ga-id.mjs';
const ALLOW = [SOURCE];
const FIX = 'import GA_ID from src/shared/ga-id.mjs';
const LITERAL = 'G-[A-Z0-9]{6,}';

test('GA_ID is a measurement ID', () => {
  assert.match(GA_ID, new RegExp(`^${LITERAL}$`));
});

test('tracked files do not copy a G- measurement ID', () => {
  for (const f of ALLOW) {
    const ids = readFileSync(f, 'utf8').match(new RegExp(LITERAL, 'g')) ?? [];
    assert.ok(ids.length > 0, `${f} must hold GA_ID`);
    for (const id of ids) assert.equal(id, GA_ID, `${f}: ${FIX}`);
  }
  let hits = '';
  try {
    hits = execFileSync('git', ['grep', '-nE', LITERAL, '--', ...ALLOW.map((f) => `:!${f}`)], { encoding: 'utf8' });
  } catch (err) {
    if (/** @type {{ status?: number }} */ (err).status !== 1) throw err;
  }
  assert.equal(hits, '', `${FIX}\n${hits}`);
});
