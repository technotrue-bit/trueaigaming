// Serves the built site and the built games on this machine and measures how long the site's page is locked while a
// game loads in it. Every page it serves carries probe.js, which reports back here, so it works in any browser,
// Safari on a simulated iPhone included (nothing has to drive the browser: one page leads to the next).
//
//   SITE=dist GAMES='{"flag-catch":"dir",...}' node tools/freeze/server.mjs
//   env: RUNS=3  OUT=results.json  ONLY=flag-catch  PORT=4100
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT ?? 4100);
const SITE = path.resolve(process.env.SITE ?? 'dist');
const GAMES = JSON.parse(process.env.GAMES ?? '{}');
const OUT = process.env.OUT ?? 'results.json';
const RUNS = Number(process.env.RUNS ?? 3);
const HOST = process.env.GAME_HOST ?? 'localhost';
const LIVE = { 'flag-catch': 'https://flag-catch.vercel.app', 'squishy-closet': 'https://squishy-closet.vercel.app', 'super-star-party': 'https://super-star-party.vercel.app' };
const ids = Object.keys(GAMES).filter((id) => !process.env.ONLY || process.env.ONLY.split(',').includes(id));
const gamePort = Object.fromEntries(Object.keys(GAMES).map((id, i) => [id, PORT + 1 + i]));
const here = import.meta.dirname;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg' };
const KINDS = (process.env.KINDS ?? 'page,play').split(',');
const queue = [];
for (let run = 1; run <= RUNS; run++) for (const id of ids) for (const kind of KINDS) queue.push({ id, kind, run });
const urlOf = (q) => (q.kind === 'page' ? `/games/${q.id}/` : `/play.html?id=${q.id}`) + (q.kind === 'page' ? '?' : '&') + `probe=${q.kind}.${q.id}.${q.run}`;
const results = [];
let at = 0;

const probe = () => fs.readFileSync(path.join(here, 'probe.js'), 'utf8');

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': type === 'text/html' ? 'no-store' : 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}

function serve(root, { site, id }) {
  return (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (site && url.pathname === '/__start') {
      at = Number(url.searchParams.get('at') ?? 0);
      return send(res, 200, 'text/html', `<!doctype html><meta name=viewport content="width=device-width"><p>starting<script>setTimeout(()=>location.replace(${JSON.stringify(queue[at] ? urlOf(queue[at]) : '/__end')}),2500)</script>`);
    }
    if (site && url.pathname === '/__end') return send(res, 200, 'text/html', '<!doctype html><p id="done">done');
    if (site && url.pathname === '/__done') return send(res, 200, 'application/json', JSON.stringify({ done: results.length, of: queue.length }));
    if (site && url.pathname === '/__report' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const r = JSON.parse(body);
        results.push(r);
        fs.writeFileSync(OUT, JSON.stringify(results));
        console.log(`[${results.length}/${queue.length}] ${r.name} ready ${r.ready} worst ${r.worst} frozen ${r.frozen} blocks ${r.blocks.map((b) => b[1]).join(',')}`);
        send(res, 200, 'application/json', JSON.stringify({ next: `/__start?at=${at + 1}` }));
      });
      return;
    }
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(root, p);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'text/plain', 'no');
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
    if (!/html|javascript|json/.test(type)) return send(res, 200, type, fs.readFileSync(file));
    let text = fs.readFileSync(file, 'utf8');
    if (site) {
      for (const [g, live] of Object.entries(LIVE)) text = text.replaceAll(live, `http://${HOST}:${gamePort[g] ?? 1}`);
      // The site only takes https games; here they are served over http.
      text = text.replace(/\.protocol\s*===\s*(["'`])https:\1/g, '.protocol').replace(/\.startsWith\((["'`])https:\/\/\1\)/g, '.startsWith("http")');
      text = text.replace(/https:\/\/www\.googletagmanager\.com/g, '/__none');
    } else text = text.replace(/https:\/\/www\.googletagmanager\.com/g, '/__none');
    if (type === 'text/html') text = text.replace(/<head>/i, () => `<head><script>${probe().replace('__ROLE__', site ? 'site' : 'game').replace('__CHANNEL__', process.env.CHANNEL ?? '')}</script>`);
    send(res, 200, type, text);
  };
}

http.createServer(serve(SITE, { site: true })).listen(PORT, '0.0.0.0');
for (const id of Object.keys(GAMES)) http.createServer(serve(path.resolve(GAMES[id]), { id })).listen(gamePort[id], '0.0.0.0');
console.log(`site on ${PORT}, games on ${JSON.stringify(gamePort)}, ${queue.length} pages to measure`);
