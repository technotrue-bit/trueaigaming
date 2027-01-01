// Walks the probe's pages in Chromium made to act like a phone: the game's frame shares the page's thread (phones
// don't give it one of its own), and the processor is slowed down. Also takes a CPU profile of each first run.
//   CPU=4 URL=http://localhost:4100 PROFILE=dir node tools/freeze/chromium.mjs
import fs from 'node:fs';
import { chromium, webkit } from 'playwright';

const BASE = process.env.URL ?? 'http://localhost:4100';
const CPU = Number(process.env.CPU ?? 4);
const ENGINE = process.env.ENGINE ?? 'chromium';
const PROFILE = process.env.PROFILE;
const browser =
  ENGINE === 'webkit'
    ? await webkit.launch()
    : await chromium.launch({ args: ['--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', ...(process.env.ISOLATED ? [] : ['--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process,BackForwardCache,ProactivelySwapBrowsingInstance,RenderDocument'])] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: ENGINE === 'webkit' ? 2 : 1, isMobile: true, hasTouch: true });
const status = async () => (await (await fetch(`${BASE}/__done`)).json());
const { of } = await status();
for (let at = 0; at < of; at++) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  let cdp = null;
  await page.goto(`${BASE}/__end`);
  if (ENGINE === 'chromium') {
    cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    if (PROFILE) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
      await cdp.send('Profiler.start');
    }
  }
  const before = (await status()).done;
  await page.goto(`${BASE}/__start?at=${at}`);
  const until = Date.now() + 200000;
  while ((await status()).done === before && Date.now() < until) await new Promise((ok) => setTimeout(ok, 500));
  if (cdp && PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    fs.mkdirSync(PROFILE, { recursive: true });
    fs.writeFileSync(`${PROFILE}/${at}.cpuprofile`, JSON.stringify(profile));
  }
  await page.close();
}
await browser.close();
