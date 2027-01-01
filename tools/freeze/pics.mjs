// Opens each game and the site's game page in Chromium, plays a step or two, and keeps pictures and any errors, so the
// fix can be looked at next to before. Also swipes the card and scrolls the page by touch.
//   SET=a-fix URL=http://localhost:4100 OUT=dir node tools/freeze/pics.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
const SET = process.env.SET;
const OUT = process.env.OUT ?? 'report';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-site-isolation-trials'] });
const log = [];
const say = (...a) => { const s = a.join(' '); log.push(s); console.log(s); };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function open(name, url, size) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => say(`${SET} ${name} PAGE ERROR`, String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && say(`${SET} ${name} console`, m.text().slice(0, 300)));
  await page.goto(url);
  return page;
}
const shot = async (page, name) => { await page.screenshot({ path: `${OUT}/${SET}-${name}.jpg`, type: 'jpeg', quality: 80, timeout: 60000 }); };
const tap = async (page, re) => page.evaluate((src) => {
  const re2 = new RegExp(src, 'i');
  const el = [...document.querySelectorAll('button,.fc-play,.item,a')].find((e) => re2.test(e.textContent.trim()) && e.getClientRects().length);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: el.textContent.trim().slice(0, 40) };
}, re).then(async (at) => { if (at) await page.touchscreen.tap(at.x, at.y); return at?.t ?? 'nothing'; });
const jobs = {
  async flag() {
    const page = await open('flag-catch', 'http://localhost:4101/index.html?seed=3', { width: 760, height: 390 });
    await page.waitForFunction(() => /out/.test(document.getElementById('fc-loading')?.className ?? 'out'), null, { timeout: 200000 });
    await wait(3000); await shot(page, 'flag-1title');
    say(SET, 'flag tap', await tap(page, '^play')); await wait(12000); await shot(page, 'flag-2pick');
    say(SET, 'flag tap', await tap(page, 'capture')); await wait(9000); await shot(page, 'flag-3next');
  },
  async match() {
    const page = await open('flag match', 'http://localhost:4101/index.html?seed=3&unlock=all&animal=lion&autostart=1', { width: 760, height: 390 });
    await page.waitForFunction(() => document.querySelector('#fc-loading.out'), null, { timeout: 200000 });
    await wait(4000); await shot(page, 'match-1start');
    await page.keyboard.down('w'); await wait(9000); await shot(page, 'match-2drive'); await page.keyboard.up('w');
    say(SET, 'match', JSON.stringify(await page.evaluate(() => ({ phase: window.__FC__?.phase?.(), t: window.__FC__?.match?.time ?? window.__FC__?.match?.t ?? null }))));
  },
  async ssp() {
    const page = await open('super-star-party', 'http://localhost:4103/index.html', { width: 390, height: 760 });
    await page.waitForFunction(() => !document.getElementById('ssp-boot-splash'), null, { timeout: 120000 });
    await wait(2500); await shot(page, 'ssp-1title');
    say(SET, 'ssp tap', await tap(page, '^play')); await wait(6000); await shot(page, 'ssp-2mode');
  },
  async aurora() {
    const page = await open('squishy-closet', 'http://localhost:4102/index.html', { width: 390, height: 760 });
    await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 120000 });
    await wait(6000); await shot(page, 'aurora-1island');
    say(SET, 'aurora tap', await tap(page, '^play')); await wait(7000); await shot(page, 'aurora-2closet');
  },
  async swipe() {
    const page = await open('card', 'http://localhost:4100/games/super-star-party/', { width: 390, height: 760 });
    const cdp = await page.context().newCDPSession(page);
    const drag = async (x0, y0, x1, y1) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * i) / 12 }] }); await wait(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(1200);
    };
    const state = () => page.evaluate(() => ({ y: Math.round(scrollY), locked: document.documentElement.classList.contains('is-card-locked'), open: !!document.querySelector('.gp-dock.is-open') }));
    await wait(9000); await shot(page, 'card-1page');
    await drag(200, 600, 200, 300); say(SET, 'scroll up the page', JSON.stringify(await state()));
    await drag(200, 200, 200, 620); say(SET, 'and back', JSON.stringify(await state()));
    await drag(80, 180, 330, 190); say(SET, 'swipe the card', JSON.stringify(await state())); await wait(2500); await shot(page, 'card-2played');
    const before = await state(); await drag(200, 12, 200, 300); const after = await state(); say(SET, 'drag down the strip: the page holds still', before.y === after.y, JSON.stringify(after));
    await drag(60, 12, 340, 14); say(SET, 'swipe the strip back', JSON.stringify(await state())); await wait(1500); await shot(page, 'card-3back');
    await drag(200, 600, 200, 300); say(SET, 'scrolls again', JSON.stringify(await state()));
  },
};
await Promise.all(Object.entries(jobs).map(([n, f]) => f().catch((e) => say(`${SET} ${n} FAILED`, String(e).slice(0, 300)))));
fs.writeFileSync(`${OUT}/${SET}-log.txt`, log.join('\n') + '\n');
await browser.close();
