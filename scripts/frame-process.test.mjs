// Where a game may load by itself inside its page (src/shared/frame-process.mjs). Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { framesRunApart } from '../src/shared/frame-process.mjs';

const chromium = (/** @type {string} */ platform, mobile = false) => ({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
  userAgentData: { mobile, platform, brands: [{ brand: 'Chromium' }, { brand: 'Google Chrome' }] },
});

test('a game loads by itself where the browser runs it apart from the page: Chromium and Firefox on computers', () => {
  for (const platform of ['Windows', 'macOS', 'Linux', 'Chrome OS']) assert.equal(framesRunApart(chromium(platform)), true, platform);
  assert.equal(framesRunApart({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0' }), true);
});

test('it never does where loading it could freeze the page: phones, tablets and Safari', () => {
  const safari = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0';
  const shared = {
    iPhone: { userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${safari} Mobile/15E148 Safari/604.1` },
    'Chrome on iPhone': { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/148.0.0.0 Mobile/15E148 Safari/604.1' },
    'iPad (says it is a Mac) and Safari on a Mac': { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${safari} Safari/605.1.15` },
    'Firefox on iPad': { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/150.0 Mobile/15E148 Safari/605.1.15' },
    'Android phone': chromium('Android', true),
    'Android tablet': chromium('Android'),
    'Firefox on Android': { userAgent: 'Mozilla/5.0 (Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0' },
    'a browser that says nothing': {},
  };
  for (const [name, nav] of Object.entries(shared)) assert.equal(framesRunApart(nav), false, name);
});
