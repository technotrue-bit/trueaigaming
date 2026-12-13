import type { Game } from './games';
import { createPlayClock } from './shared/play-clock.mjs';
import { PLAY_TIME_GAMES } from './shared/player-stats.mjs';

/** How often the page checks whether the game is on screen and sends a counted minute. */
const CHECK_MS = 5000;

/**
 * Play time for the signed-in player's profile stats (shared/play-clock.mjs). Counts while the visit is live and the
 * tab is on screen, and adds it to the account with add_play_time, about once a minute. Only for games listed in
 * PLAY_TIME_GAMES, only with accounts switched on, and only when signed in: otherwise nothing is counted or sent.
 * The game itself is never told.
 */
export function startPlayTime(game: Game, isLive: () => boolean): void {
  if (import.meta.env.VITE_SUBMISSIONS_ENABLED !== 'true') return;
  if (!PLAY_TIME_GAMES.includes(game.id)) return;
  void (async () => {
    const { supabase } = await import('./account/client');
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const clock = createPlayClock({
      now: () => performance.now(),
      async send(seconds) {
        const { error } = await supabase.rpc('add_play_time', { p_game: game.id, p_seconds: seconds });
        if (error) throw error;
      },
    });
    const check = () => clock.set(isLive() && document.visibilityState === 'visible');
    check();
    window.setInterval(() => {
      check();
      void clock.tick();
    }, CHECK_MS);
    document.addEventListener('visibilitychange', () => {
      check();
      if (document.visibilityState === 'hidden') void clock.flush();
    });
    window.addEventListener('pagehide', () => {
      clock.set(false);
      void clock.flush();
    });
  })().catch((err) => console.warn('Play time is off for this visit.', err));
}
