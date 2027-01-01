// @ts-check
// Whether a game framed on a page can load without freezing that page (the live preview in src/game-page.ts).
//
// A hosted game builds its whole world in one go as it starts, which keeps its browser process busy for seconds. Where
// the browser runs a frame from another site in a process of its own, the page around it stays smooth. Where it shares
// the page's process, nothing on the page answers (scrolling, taps, the menu) until the game is up:
//  - Chrome, Edge and other Chromium browsers on computers: their own process (Site Isolation);
//  - Firefox on computers: their own process (Fission);
//  - Chrome on Android: only some sites get one, so it can't be counted on;
//  - Safari, and every browser on an iPhone or iPad (WebKit): not counted on either.
// No browser says which it does, so this goes by the browser, and says no to any it doesn't know.

/**
 * @param {{
 *   userAgent?: string,
 *   userAgentData?: { mobile?: boolean, platform?: string, brands?: { brand: string }[] },
 * }} nav the browser's navigator
 * @returns {boolean} true only where a game in a frame is known to run apart from the page
 */
export function framesRunApart(nav) {
  const ua = nav.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  const data = nav.userAgentData;
  if (data) {
    if (data.mobile || data.platform === 'Android') return false;
    return (data.brands ?? []).some((b) => b.brand === 'Chromium');
  }
  return /\bFirefox\/\d/.test(ua);
}
