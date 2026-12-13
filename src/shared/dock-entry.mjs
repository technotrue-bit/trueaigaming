// @ts-check
// The history entry for a game playing full screen from its card on a phone (src/game-page.ts), so the phone's own Back
// (the iPhone's edge swipe, Safari's back button, Android's back button) puts the game back in its card.
//
// Safari hides an entry a page adds unless the page was touched in the last few seconds, and going Back from a hidden
// entry skips the page it was added on as well, since that is the page the visitor thinks they are on (WebKit's
// WebBackForwardList::itemStartingAtIndexSkippingItemsAddedByJSWithoutUserGesture). Chrome skips such entries too. A
// swipe isn't a touch that counts there, so an entry added as the card was swiped sent Back from the game past the
// game's page to the page before it (the home page). So the entry is added only once the page has just been touched:
// at once if it has, otherwise at the first tap after that (a tap in the game counts for the page around it too).
// Until then Back leaves the game's page, as it would with no entry at all, and ← Card still turns the card round.
// Pure over its options, so the tests drive it without a browser.

/** How often to look for a touch while the entry waits for one. */
export const LOOK_EVERY_MS = 200;

/**
 * @param {{
 *   touched: () => boolean,
 *   add: () => void,
 *   every: (look: () => void, ms: number) => number,
 *   stop: (id: number) => void,
 * }} options touched: the page has just been touched (navigator.userActivation.isActive); add: adds the entry
 *   (history.pushState); every/stop: setInterval/clearInterval
 */
export function createDockEntry({ touched, add, every, stop }) {
  /** @type {number | null} the look running while the entry waits, or null */
  let look = null;

  function cancel() {
    if (look !== null) stop(look);
    look = null;
  }

  return {
    /** The game went full screen: add its entry now if the page has just been touched, otherwise at the first touch. */
    open() {
      cancel();
      if (touched()) return add();
      look = every(() => {
        if (!touched()) return;
        cancel();
        add();
      }, LOOK_EVERY_MS);
    },
    /** The game went back into its card: an entry still waiting for a touch isn't wanted any more. */
    cancel,
    /** The entry is still waiting for a touch. */
    get waiting() {
      return look !== null;
    },
  };
}
