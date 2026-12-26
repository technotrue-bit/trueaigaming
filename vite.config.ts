import { defineConfig, type Plugin } from 'vite';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { countText, gridHtml, homeJsonLd, llmsFullTxt, llmsTxt, loadGames, sitemapXml, writeGamePages, type Game } from './scripts/seo.mjs';
import { loadPublishedGames } from './scripts/published-games.mjs';
import { ensureThumbVariants, gtagHtml, thumbSrcset } from './scripts/perf.mjs';

const GAMES_JSON = resolve(import.meta.dirname, 'public/games.json');
const DIST_GAMES_JSON = resolve(import.meta.dirname, 'dist/games.json');

/**
 * The list every consumer uses: first-party games from public/games.json, then approved submissions. This is the only
 * place that reads the environment. A collision, a bad row or a missing Supabase setting throws, so no partial list is
 * ever built.
 */
async function combinedGames(): Promise<Game[]> {
  const games = loadGames();
  // Smaller thumbnail copies for the home cards (generated here, gitignored), then the srcset that lists them.
  await ensureThumbVariants(games);
  for (const g of games) g.thumbnailSrcset = thumbSrcset(g);
  let published: Game[] = [];
  try {
    published = await loadPublishedGames({ env: process.env, existingIds: games.map((g) => g.id) });
  } catch (err) {
    // Production must still fail the build rather than silently drop community games.
    // A preview can go up without them when Supabase is briefly unreachable, so the speed work can be tested.
    if (process.env.VERCEL_ENV === 'production') throw err;
    console.warn('Published submissions skipped for this preview build:', err);
  }
  return [...games, ...published];
}

/**
 * SEO from the combined list: prerendered home grid + JSON-LD, generated /games/<id>/ pages (written to games/,
 * gitignored), dist/sitemap.xml, dist/llms.txt, dist/llms-full.txt and dist/games.json. Dev serves the same list at /games.json. Adding a game to
 * games.json, or approving a submission, updates all of it.
 */
function seo(initial: Game[]): Plugin {
  let games = initial;
  return {
    name: 'trueaigaming-seo',
    transformIndexHtml: {
      handler(html, ctx) {
        if (ctx.path !== '/index.html') return;
        // Function replacements so "$&" etc. in game names are inserted literally.
        const out = html
          .replace('<p id="count" class="muted" aria-live="polite"></p>', () => `<p id="count" class="muted" aria-live="polite">${countText(games.length)}</p>`)
          .replace('<ul id="grid" class="grid" aria-busy="true"></ul>', () => `<ul id="grid" class="grid">\n        ${gridHtml(games)}\n      </ul>`)
          .replace('</head>', () => `  ${homeJsonLd(games)}\n  </head>`);
        if (!out.includes('<ul id="grid" class="grid">')) throw new Error('seo: #grid placeholder not found in index.html');
        return out;
      },
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(games) });
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt(games) });
      this.emitFile({ type: 'asset', fileName: 'llms-full.txt', source: llmsFullTxt(games) });
    },
    closeBundle() {
      // Runs after Vite has copied public/ into dist/, so this replaces the copy of public/games.json. The browser fetches
      // /games.json at run time (src/games.ts), so it must see the same list as the prerender.
      writeFileSync(DIST_GAMES_JSON, `${JSON.stringify(games, null, 2)}\n`);
    },
    configureServer(server) {
      // Keep the list and the generated game pages in sync while `npm run dev` runs. A failed reload is logged, and the
      // last complete list stays in use.
      const reload = async () => {
        try {
          const next = await combinedGames();
          writeGamePages(next);
          games = next;
        } catch (err) {
          server.config.logger.error(`[seo] games not reloaded, still serving the previous list: ${err instanceof Error ? err.message : String(err)}`);
        }
      };
      server.watcher.add(GAMES_JSON);
      server.watcher.on('change', (file) => {
        if (file === GAMES_JSON) void reload();
      });
      server.middlewares.use('/games.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(games, null, 2));
      });
      server.middlewares.use('/sitemap.xml', (_req, res) => {
        res.setHeader('Content-Type', 'application/xml');
        res.end(sitemapXml(games));
      });
      server.middlewares.use('/llms.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(llmsTxt(games));
      });
      server.middlewares.use('/llms-full.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(llmsFullTxt(games));
      });
    },
  };
}

/** Origins of the hosted games (not external, not blob), for connection hints. */
function gameOrigins(games: Game[]): string[] {
  return [...new Set(games.filter((g) => !g.external).map((g) => new URL(g.playUrl).origin))];
}

/**
 * Speed work on the HTML that the games list drives:
 *  - home page: dns-prefetch for each game's origin (a tap on Play then skips the lookup);
 *  - play.html: a baked-in map of id -> game address, so the page can start the game's frame before play.ts and
 *    games.json have loaded (see the inline script in play.html), and the deferred Google tag that waits for the game;
 *  - CSS under 24 KB is inlined into the home, play and game pages, which removes the render-blocking stylesheet request.
 */
function speed(initial: Game[]): Plugin {
  const games = initial;
  return {
    name: 'trueaigaming-speed',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        let out = html.replace('<!--__GTAG__-->', () => gtagHtml({ waitForGame: ctx.path === '/play.html' }));
        if (ctx.path === '/index.html') {
          const hints = gameOrigins(games).map((o) => `<link rel="dns-prefetch" href="${o}" />`).join('\n    ');
          out = out.replace('</head>', () => `  ${hints}\n  </head>`);
        }
        if (ctx.path === '/play.html') {
          // u, d and m start the frame early, and c (the game keeps a device copy: cloudSave or deviceCopy) lets play.html
          // answer the game's first tag:hello. The rest lets play.ts run the game from this map alone when games.json
          // can't be fetched (bakedGame in play.ts), since both come from this same list.
          const map: Record<string, Record<string, string | number>> = {};
          const flag = (on: unknown, key: string) => (on === true ? { [key]: 1 } : {});
          const size = (v: unknown, key: string) => (typeof v === 'number' ? { [key]: v } : {});
          for (const g of games) {
            if (g.external) continue;
            map[g.id] = {
              u: g.playUrl,
              n: g.name,
              ...flag(g.daily, 'd'),
              ...flag(g.moveCode, 'm'),
              ...flag(g.cloudSave || g.deviceCopy, 'c'),
              ...flag(g.cloudSave, 's'),
              ...flag(g.deviceCopy, 'v'),
              ...flag(g.online, 'o'),
              // A paid game's price: play.html then leaves the frame to play.ts, which checks the player owns it.
              ...size(g.priceCents, 'p'),
              // A Steam game's store page: play.html starts its demo (?demo=1) and play.ts links to Steam.
              ...(typeof g.steamUrl === 'string' ? { sd: g.steamUrl } : {}),
              ...size(g.minWidth, 'w'),
              ...size(g.minHeight, 'h'),
              ...size(g.minWidthLandscape, 'lw'),
              ...size(g.minHeightLandscape, 'lh'),
            };
          }
          const json = JSON.stringify(map).replace(/</g, '\\u003c');
          out = out.replace('/*__GAME_MAP__*/{}', () => json);
        }
        if (ctx.bundle && /^\/(index|play)\.html$|^\/games\//.test(ctx.path)) {
          out = out.replace(/<link rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/g, (tag, href: string) => {
            const asset = ctx.bundle![href.replace(/^\//, '')];
            if (!asset || asset.type !== 'asset' || typeof asset.source !== 'string' || asset.source.length > 24_000) return tag;
            return `<style>${asset.source}</style>`;
          });
        }
        return out;
      },
    },
  };
}

export default defineConfig(async () => {
  const games = await combinedGames();
  return {
    plugins: [seo(games), speed(games)],
    build: {
      rollupOptions: {
        input: {
          main: resolve(import.meta.dirname, 'index.html'),
          play: resolve(import.meta.dirname, 'play.html'),
          account: resolve(import.meta.dirname, 'account.html'),
          submit: resolve(import.meta.dirname, 'submit.html'),
          submissions: resolve(import.meta.dirname, 'submissions.html'),
          admin: resolve(import.meta.dirname, 'admin.html'),
          profile: resolve(import.meta.dirname, 'profile.html'),
          privacy: resolve(import.meta.dirname, 'privacy.html'),
          terms: resolve(import.meta.dirname, 'terms.html'),
          flagPopPrivacy: resolve(import.meta.dirname, 'flag-pop/privacy/index.html'),
          flagPopSupport: resolve(import.meta.dirname, 'flag-pop/support/index.html'),
          ...writeGamePages(games),
        },
      },
    },
  };
});
