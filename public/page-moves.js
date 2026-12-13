// Smooth moves between TrueAIGaming's pages, with the browser's own page transitions (the look is in src/style.css).
// Going from the home page to a game's page, the game's picture on its card grows into the big picture on its page,
// and shrinks back into the card on the way home. Every other page change is a quick soft fade. Browsers without
// page transitions, and visitors who asked for less motion, simply switch pages as before.
//
// Quick taps in and out must never wait on, stack or lose to a move:
// - Leaving a page within a moment of arriving (or mid-move) switches at once, with no move and no snapshot to take.
// - On phones, the browser's own back swipe already animates, so going back or forward switches at once.
// - A tap while a move is still playing ends the move and lands on what was tapped (during a move the browser shows
//   a picture of the page, which would otherwise swallow the tap).
// Loaded as a plain script in <head>, so it's listening before the new page first shows.
(() => {
  if (!('onpagereveal' in window)) return;
  const NAME = 'game-media';
  /** Leaving sooner than this after arriving counts as moving quickly. */
  const QUICK_MS = 700;
  const touch = matchMedia('(pointer: coarse)').matches;
  const path = (url) => {
    try {
      return new URL(url, location.href).pathname;
    } catch {
      return '';
    }
  };
  const isHome = (url) => /^\/(index\.html)?$/.test(path(url));
  const gameId = (url) => {
    const m = path(url).match(/^\/games\/([^/]+)\/?$/);
    return m ? decodeURIComponent(m[1]) : null;
  };
  const cover = (id) => document.querySelector(`.card[data-game="${CSS.escape(id)}"] .card-cover`);
  const touched = new Set();
  const setName = (el, name) => {
    if (!el) return;
    el.style.viewTransitionName = name;
    touched.add(el);
  };
  const clear = () => {
    touched.forEach((el) => (el.style.viewTransitionName = ''));
    touched.clear();
  };

  let arrivedAt = performance.now();
  /** The move bringing this page in, while it plays. */
  let moving = null;
  const settle = () => {
    moving = null;
    clear();
  };

  // Leaving a page: name the picture that should carry over, or skip the move when they're moving quickly.
  addEventListener('pageswap', (event) => {
    clear();
    const vt = event.viewTransition;
    const to = event.activation?.entry?.url;
    if (!vt || !to) return;
    const quick = moving || performance.now() - arrivedAt < QUICK_MS;
    const swipe = touch && event.activation.navigationType === 'traverse';
    const busy = document.body?.matches('.is-launching, .is-closing, .is-playing');
    if (quick || swipe || busy) {
      vt.skipTransition();
      return;
    }
    if (isHome(location.href)) {
      const id = gameId(to);
      if (id) setName(cover(id), NAME);
    } else if (gameId(location.href) && isHome(to)) {
      // A game playing in the big picture carries over as itself, not the screenshot under it.
      const live = document.querySelector('.gp-live.is-shown:not(.is-hidden-slide)');
      if (live) {
        setName(document.querySelector('.gp-stage'), 'none');
        setName(live, NAME);
      }
    }
  });

  // Arriving: back home from a game's page, its card's picture is where the big picture lands.
  addEventListener('pagereveal', (event) => {
    clear();
    arrivedAt = performance.now();
    const vt = event.viewTransition;
    if (!vt) return;
    if (touch && window.navigation?.activation?.navigationType === 'traverse') {
      vt.skipTransition();
      return;
    }
    const from = window.navigation?.activation?.from?.url;
    const id = from && isHome(location.href) ? gameId(from) : null;
    if (id) setName(cover(id), NAME);
    moving = vt;
    vt.finished.finally(settle);
  });
  // Back from the browser's page cache: it counts as just arrived.
  addEventListener('pageshow', (event) => {
    if (event.persisted) arrivedAt = performance.now();
  });

  // A tap during a move: end the move now, and send the tap to what's under the finger, not the page's picture.
  let tapAt = null;
  addEventListener(
    'pointerdown',
    (event) => {
      if (!moving) return;
      tapAt = { x: event.clientX, y: event.clientY, t: performance.now() };
      moving.skipTransition();
    },
    { capture: true },
  );
  addEventListener(
    'click',
    (event) => {
      const tap = tapAt;
      tapAt = null;
      if (!tap || performance.now() - tap.t > 1000 || event.target !== document.documentElement) return;
      const el = document.elementFromPoint(tap.x, tap.y);
      const target = el?.closest('a[href], button, summary, label, [role="button"], [tabindex]') ?? el;
      if (!target || target === document.documentElement || target === document.body) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      target.click();
    },
    { capture: true },
  );
})();
