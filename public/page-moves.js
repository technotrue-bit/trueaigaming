// Smooth moves between TrueAIGaming's pages, with the browser's own page transitions (the look is in src/style.css).
// Going from the home page to a game's page, the game's picture on its card grows into the big picture on its page,
// and shrinks back into the card on the way home. Every other page change is a quick soft fade. Browsers without
// page transitions, and visitors who asked for less motion, simply switch pages as before.
// Loaded as a plain script in <head>, so it's listening before the new page first shows.
(() => {
  if (!('onpagereveal' in window)) return;
  const NAME = 'game-media';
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

  // Leaving a page: name the picture that should carry over.
  addEventListener('pageswap', (event) => {
    clear();
    const vt = event.viewTransition;
    const to = event.activation?.entry?.url;
    if (!vt || !to) return;
    if (isHome(location.href)) {
      const id = gameId(to);
      if (id) setName(cover(id), NAME);
    } else if (gameId(location.href) && isHome(to)) {
      // A game playing in the big picture carries over as itself, not the screenshot under it.
      const live = document.querySelector('.gp-live.is-shown:not(.is-hidden-slide)');
      if (live && !document.body.classList.contains('is-playing')) {
        setName(document.querySelector('.gp-stage'), 'none');
        setName(live, NAME);
      }
    }
  });

  // Arriving back home from a game's page: its card's picture is where the big picture lands.
  addEventListener('pagereveal', (event) => {
    clear();
    const vt = event.viewTransition;
    if (!vt) return;
    const from = window.navigation?.activation?.from?.url;
    const id = from && isHome(location.href) ? gameId(from) : null;
    if (id) setName(cover(id), NAME);
    vt.finished.finally(clear);
  });
})();
