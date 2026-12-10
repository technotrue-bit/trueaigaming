// Plain-language sign-in errors. Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AUTH_MESSAGES, authErrorMessage } from '../src/shared/auth-messages.mjs';

test('a wrong password says so instead of "Something went wrong"', () => {
  assert.match(authErrorMessage({ code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' }) ?? '', /Wrong email or password/);
});

test('every listed code has its own message', () => {
  for (const [code, text] of Object.entries(AUTH_MESSAGES)) assert.equal(authErrorMessage({ code }), text);
});

test('a 429 with an unknown code gets the rate-limit line', () => {
  assert.equal(authErrorMessage({ code: 'something_new', status: 429 }), AUTH_MESSAGES.over_request_rate_limit);
});

test('unknown codes, plain errors and non-objects give null, so the page keeps its fallback', () => {
  for (const value of [{ code: 'unexpected_failure', status: 500 }, new Error('VITE_SUPABASE_URL is not set'), null, undefined, 'invalid_credentials', { code: 'toString' }, { code: '__proto__' }]) {
    assert.equal(authErrorMessage(value), null);
  }
});

test('Supabase\'s own message text is never what is shown', () => {
  assert.notEqual(authErrorMessage({ code: 'invalid_credentials', message: '<b>raw</b>' }), '<b>raw</b>');
});

test('the account page routes errors through authErrorMessage', () => {
  const source = readFileSync(resolve(import.meta.dirname, '../src/account/account.ts'), 'utf8');
  assert.match(source, /authErrorMessage\(err\) \?\? FALLBACK/);
});
