// The offline copy of TrueAIGaming for players who keep a bought game on their device (src/offline.ts registers it,
// only when they ask). It never touches /api/ or another site. With a connection, pages, the game list and the
// game's own files always come from the network first, so every update arrives on its own; the copy is only used
// when the network can't be reached. Build files under /assets/ never change once built, so they come from the copy.
const CACHE = 'tag-offline-v1';
/** The site's own pages and files the arcade needs to open offline. */
const SHELL = ['/', '/play.html', '/games.json', '/site.webmanifest', '/icon-192.png', '/icon-512.png', '/favicon.svg'];
const MAX_FILES = 400;
const MAX_BYTES = 200 * 1024 * 1024;
/** File references inside HTML, JS and CSS: quoted or url() paths ending in a known file type. */
const REF = /["'`(]((?:\.{1,2}\/|\/)?[\w@%~+\-./]+\.(?:js|mjs|css|woff2?|wasm|json|webmanifest|png|webp|jpe?g|svg|gif|mp3|ogg|wav|m4a|glb|gltf|bin|ktx2))(?:\?[^"'`)\s]*)?["'`)]/g;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Whether this site's request is one the copy may hold: never the API, a sign-in page or another site. */
function keepable(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return false;
  return true;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!keepable(url)) return;
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(fromCopyFirst(req));
    return;
  }
  event.respondWith(fromNetworkFirst(req));
});

async function fromCopyFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') cache.put(req, res.clone());
  return res;
}

async function fromNetworkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    // Keep only what was already saved for offline play, so the copy stays the size of what the player chose.
    if (res.ok && res.type === 'basic' && (await cache.match(req, { ignoreSearch: req.mode === 'navigate' }))) {
      cache.put(req, res.clone());
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

/** Fetches a file into the copy. Unchanging build files already saved are not fetched again. */
async function save(cache, url, sum) {
  const fixed = /\/assets\/[^/]+-[\w-]{6,}\.\w+$/.test(url.pathname);
  if (fixed) {
    const hit = await cache.match(url.href);
    if (hit) {
      sum.bytes += Number(hit.headers.get('content-length') || 0);
      return hit.clone();
    }
  }
  const res = await fetch(url.href, { cache: 'no-cache' });
  if (!res.ok || res.type !== 'basic') return null;
  const body = await res.clone().arrayBuffer();
  sum.bytes += body.byteLength;
  if (sum.bytes > MAX_BYTES) throw new Error('too big');
  await cache.put(url.href, res.clone());
  return res;
}

/** Saves `start` and every file it leads to inside `scope`, following references in HTML, JS and CSS. */
async function crawl(cache, starts, scope, seen, sum, follow = () => true) {
  const queue = starts.map((s) => new URL(s, self.location.origin));
  while (queue.length) {
    const url = queue.shift();
    url.hash = '';
    if (seen.has(url.href) || !url.pathname.startsWith(scope) || !keepable(url) || !follow(url)) continue;
    seen.add(url.href);
    if (seen.size > MAX_FILES) throw new Error('too many files');
    const res = await save(cache, url, sum).catch((err) => {
      if (err instanceof Error && err.message === 'too big') throw err;
      return null;
    });
    if (!res) continue;
    const type = res.headers.get('content-type') || '';
    if (!/html|javascript|css/.test(type)) continue;
    const text = await res.text();
    for (const m of text.matchAll(REF)) {
      try {
        // A bare "assets/x.js" or "/assets/x.js" in built JS is relative to the page; "./x.js" is relative to the file.
        const ref = m[1];
        const base = ref.startsWith('./') || ref.startsWith('../') || ref.startsWith('/') ? url : new URL(scope, self.location.origin);
        queue.push(new URL(ref, base));
      } catch {
        /* Not a path. */
      }
    }
  }
}

/** Saves the arcade and one game (`game` is its copy's folder, such as /g/flag-catch/), then drops its old files. */
async function download(game) {
  const cache = await caches.open(CACHE);
  const seen = new Set();
  const sum = { bytes: 0 };
  // The arcade's own pages, and the build files under /assets/ they lead to (not every picture on the site).
  const shell = (url) => SHELL.includes(url.pathname) || url.pathname.startsWith('/assets/');
  await crawl(cache, SHELL, '/', new Set(), { bytes: 0 }, shell).catch(() => {});
  await crawl(cache, [game], game, seen, sum);
  if (!seen.has(new URL(game, self.location.origin).href)) throw new Error('not saved');
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith(game) && !seen.has(req.url)) await cache.delete(req);
  }
  return { files: seen.size, bytes: sum.bytes };
}

async function remove(game) {
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) if (new URL(req.url).pathname.startsWith(game)) await cache.delete(req);
}

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object' || typeof msg.game !== 'string' || !/^\/g\/[a-z0-9-]+\/$/.test(msg.game)) return;
  const reply = (data) => event.source && event.source.postMessage({ ...data, game: msg.game });
  if (msg.type === 'tag:offline-save') {
    event.waitUntil(
      download(msg.game).then(
        (done) => reply({ type: 'tag:offline-saved', ...done }),
        (err) => reply({ type: 'tag:offline-failed', reason: err instanceof Error ? err.message : 'failed' }),
      ),
    );
  } else if (msg.type === 'tag:offline-remove') {
    event.waitUntil(remove(msg.game).then(() => reply({ type: 'tag:offline-removed' })));
  }
});
