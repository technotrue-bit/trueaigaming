// @ts-check
/**
 * A Steam store page for a game: https://store.steampowered.com/app/<number>/..., nothing else. Shared by the site
 * (src/games.ts, src/steam.ts) and the build (scripts/seo.mjs), so both read games.json's steamUrl the same way.
 * @param {unknown} value
 * @returns {value is string}
 */
export function isSteamUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'store.steampowered.com' && !url.username && !url.password && !url.port && /^\/app\/\d+(\/|$)/.test(url.pathname);
  } catch {
    return false;
  }
}
