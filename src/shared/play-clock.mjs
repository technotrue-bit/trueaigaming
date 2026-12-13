// @ts-check
// Counts the time a game is really being played on the play page, for the account's play time (play_time in
// supabase/migrations/0006_player_stats.sql). Time counts only while the clock is running: the visit is live (not a
// preview behind a game page) and the tab is on screen. Every minute counted is sent; when the tab is hidden or the
// page closes, what is left is sent too, if it is at least a few seconds. A send that fails keeps its seconds for the
// next one. Pure over `now` and `send`, so the tests drive it without a browser or a clock.

/** Seconds counted before a send. */
export const SEND_EVERY = 60;
/** Leftover seconds worth a send when the tab hides. Less waits for the next visit's first send. */
const MIN_FLUSH = 5;
/** Most seconds held after failed sends; the database adds at most two minutes a call anyway. */
const MAX_HELD = 600;

/**
 * @param {{ now: () => number, send: (seconds: number) => Promise<unknown> }} options now in milliseconds
 */
export function createPlayClock({ now, send }) {
  /** @type {number | null} when the clock last started, or null while stopped */
  let since = null;
  /** milliseconds counted and not sent yet */
  let held = 0;
  let sending = false;

  function take() {
    if (since !== null) {
      const t = now();
      held = Math.min(held + Math.max(0, t - since), MAX_HELD * 1000);
      since = t;
    }
  }

  /** @param {number} minSeconds */
  async function sendHeld(minSeconds) {
    take();
    const seconds = Math.floor(held / 1000);
    if (sending || seconds < minSeconds) return;
    sending = true;
    held -= seconds * 1000;
    try {
      await send(seconds);
    } catch {
      held = Math.min(held + seconds * 1000, MAX_HELD * 1000);
    } finally {
      sending = false;
    }
  }

  return {
    /** Starts or stops counting. */
    /** @param {boolean} running */
    set(running) {
      take();
      since = running ? (since ?? now()) : null;
    },
    /** Call every few seconds: sends once a minute has been counted. */
    tick() {
      return sendHeld(SEND_EVERY);
    },
    /** The tab hid or the page is closing: sends what is left. */
    flush() {
      return sendHeld(MIN_FLUSH);
    },
    /** Seconds counted and not sent yet, for tests. */
    get held() {
      take();
      return Math.floor(held / 1000);
    },
  };
}
