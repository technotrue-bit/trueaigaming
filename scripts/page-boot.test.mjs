// Page boot: handlers first, throws become a notice. Run with `npm test`.
// The helper exists because account and submit kept dying the same way: a throw during setup
// skipped Try again (d72f59d) or a native submit (26c854c), and a later success line wiped a
// route() error (ff79d29). The sequences named legacy* copy those pre-fix boots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bootPage, showWhenClear } from '../src/shared/page-boot.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');

/** @returns {EventTarget & { hidden: boolean }} */
function el() {
  return Object.assign(new EventTarget(), { hidden: true });
}

/**
 * Account boot from d72f59d^: retry is the last line of wire(), inside the try. A throw on the
 * first line of wire() (missing Supabase settings) leaves Try again visible but unwired.
 * @param {{ retry: EventTarget, wire: () => void, route: () => void, onError: () => void }} opts
 */
function legacyAccountBootBeforeD72({ retry, wire, route, onError }) {
  try {
    wire();
    retry.addEventListener('click', () => route());
  } catch {
    onError();
  }
  void route();
}

/**
 * Submit boot from 26c854c^: the no-post guard uses submitForm.addEventListener without ?.,
 * outside the try. A missing form throws before wire() and before the catch, so the notice
 * never changes and native submit is not blocked.
 * @param {{ retry: EventTarget, form: EventTarget | null, wire: () => void, route: () => void, onError: () => void }} opts
 */
function legacySubmitBootBeforeOptionalForm({ retry, form, wire, route, onError }) {
  retry.addEventListener('click', () => route());
  form.addEventListener('submit', (event) => event.preventDefault());
  try {
    wire();
    void route();
  } catch {
    onError();
  }
}

test('bootPage keeps Try again wired when setup throws (the d72f59d hole)', async () => {
  const retry = el();
  const notice = { text: 'Loading…', retry: false };
  let routed = 0;
  await bootPage({
    bind: [() => retry.addEventListener('click', () => routed++)],
    setup() {
      throw new Error('VITE_SUPABASE_URL is not set, so accounts cannot load. Set it at build time.');
    },
    start() {
      routed += 10;
    },
    onError() {
      notice.text = 'Something went wrong, try again.';
      notice.retry = true;
    },
  });
  retry.dispatchEvent(new Event('click'));
  assert.equal(notice.text, 'Something went wrong, try again.');
  assert.equal(notice.retry, true);
  // start() ran once (+10) and the click reached route() (+1).
  assert.equal(routed, 11);
});

test('pre-d72f59d account boot leaves Try again dead when wire throws', () => {
  const retry = el();
  const notice = { text: 'Loading…', retry: false };
  let routed = 0;
  legacyAccountBootBeforeD72({
    retry,
    wire() {
      throw new Error('VITE_SUPABASE_URL is not set, so accounts cannot load. Set it at build time.');
    },
    route() {
      routed += 1;
    },
    onError() {
      notice.text = 'Something went wrong, try again.';
      notice.retry = true;
    },
  });
  assert.equal(notice.retry, true);
  assert.equal(routed, 1, 'route() at the end of boot still runs');
  retry.dispatchEvent(new Event('click'));
  assert.equal(routed, 1, 'click does nothing: retry was never registered');
});

test('bootPage contains a missing-form throw and still binds retry (the 26c854c hole)', async () => {
  const retry = el();
  /** @type {EventTarget | null} */
  const form = null;
  const notice = { shown: false };
  let wired = false;
  let routed = 0;
  await bootPage({
    bind: [
      () => retry.addEventListener('click', () => routed++),
      () => form.addEventListener('submit', (event) => event.preventDefault()),
    ],
    setup() {
      wired = true;
    },
    start() {
      routed += 10;
    },
    onError() {
      notice.shown = true;
    },
  });
  assert.equal(notice.shown, true);
  assert.equal(wired, true);
  retry.dispatchEvent(new Event('click'));
  assert.equal(routed, 11);
});

test('pre-26c854c submit boot throws past the catch when the form is missing', () => {
  const retry = el();
  let caught = false;
  assert.throws(
    () =>
      legacySubmitBootBeforeOptionalForm({
        retry,
        form: null,
        wire() {},
        route() {},
        onError() {
          caught = true;
        },
      }),
    { name: 'TypeError' },
  );
  assert.equal(caught, false);
});

test('bootPage still starts after setup throws, and start throws become a notice', async () => {
  const seen = [];
  await bootPage({
    setup() {
      throw new Error('setup');
    },
    start() {
      seen.push('start');
      throw new Error('start');
    },
    onError(error) {
      seen.push(/** @type {Error} */ (error).message);
    },
  });
  assert.deepEqual(seen, ['setup', 'start', 'start']);
});

test('bootPage contains an onError throw so later binds still run', () => {
  let second = false;
  bootPage({
    bind: [
      () => {
        throw new Error('first');
      },
      () => {
        second = true;
      },
    ],
    onError() {
      throw new Error('onError');
    },
  });
  assert.equal(second, true);
});

test('showWhenClear keeps a route() error (the ff79d29 hole)', () => {
  const notice = el();
  notice.hidden = false;
  let shown = '';
  showWhenClear(notice, () => {
    shown = 'Password updated.';
  });
  assert.equal(shown, '');
  notice.hidden = true;
  showWhenClear(notice, () => {
    shown = 'Password updated.';
  });
  assert.equal(shown, 'Password updated.');
});

test('every page entry script starts through bootPage', () => {
  /** @type {string[]} */
  const entries = [];
  for (const file of readdirSync(ROOT).filter((name) => name.endsWith('.html'))) {
    const html = read(file);
    for (const match of html.matchAll(/<script type="module" src="(\/src\/[^"]+)"/g)) {
      entries.push(match[1].slice(1));
    }
  }
  entries.push('src/game-page.ts');
  const unique = [...new Set(entries)].sort();
  assert.deepEqual(unique, [
    'src/account/account.ts',
    'src/account/submissions.ts',
    'src/account/submit.ts',
    'src/admin/review.ts',
    'src/analytics.ts',
    'src/game-page.ts',
    'src/home.ts',
    'src/play.ts',
    'src/profile/profile.ts',
  ]);
  for (const file of unique) {
    const source = read(file);
    assert.match(source, /from ['"].*page-boot\.mjs['"]/, file);
    assert.match(source, /\bbootPage\(/, file);
  }
});
