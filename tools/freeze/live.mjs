// Opens the live site's game pages and play pages, waits for each game to say it's ready, and keeps the longest time the
// page was held up, any errors and a picture. The frame shares the page's thread, as on a phone.
//   OUT=dir node tools/freeze/live.mjs
import fs from 'node:fs';
import { chromium } from 'playwright';
const OUT = process.env.OUT ?? 'report';
const BASE = process.env.URL ?? 'https://trueaigaming.com';
fs.mkdirSync(OUT, { recursive: true });
const log = [];
const say = (...a) => { const s = a.join(' '); log.push(s); console.log(s); };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process'] });
for (const id of ['flag-catch', 'squishy-closet', 'super-star-party']) for (const way of ['page', 'play']) {
  const ctx = await browser.newContext({ viewport: way === 'play' && id === 'flag-catch' ? { width: 760, height: 390 } : { width: 390, height: 760 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    if (window.top !== window) return;
    const p = (window.__beat = { worst: 0, at: 0, ready: 0, said: [] });
    let last = performance.now();
    setInterval(() => { const n = performance.now(); if (n - last - 10 > p.worst) { p.worst = n - last - 10; p.at = last; } last = n; }, 10);
    addEventListener('message', (e) => { const t = e.data && e.data.type; if (typeof t === 'string' && !p.said.includes(t)) { p.said.push(t); if (/ready/.test(t) && !p.ready) p.ready = performance.now(); } });
  });
  const page = await ctx.newPage();
  const files = new Set();
  page.on('response', (r) => { if (/vercel\.app\/assets\/(index|main)-.*\.js/.test(r.url())) files.add(r.url().replace(/^https:\/\//, '') + ' ' + r.status()); });
  page.on('pageerror', (e) => say(id, way, 'PAGE ERROR', String(e).slice(0, 300)));
  try {
    const res = await page.goto(way === 'page' ? `${BASE}/games/${id}/` : `${BASE}/play.html?id=${id}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const ok = await page.waitForFunction(() => window.__beat.ready > 0, null, { timeout: 150000, polling: 500 }).then(() => true, () => false);
    await wait(6000);
    const b = await page.evaluate(() => window.__beat);
    say(id, way, res.status(), page.url(), ok ? 'ready' : 'NOT READY', `${(b.ready / 1000).toFixed(1)} s, longest hold ${(b.worst / 1000).toFixed(2)} s at ${(b.at / 1000).toFixed(1)} s, said ${b.said.join()}`, [...files].join(' '));
    await page.screenshot({ path: `${OUT}/live-${id}-${way}.jpg`, type: 'jpeg', quality: 80, timeout: 90000 });
  } catch (e) { say(id, way, 'FAILED', String(e).slice(0, 300)); }
  await ctx.close();
}
fs.writeFileSync(`${OUT}/live.txt`, log.join('\n') + '\n');
await browser.close();
