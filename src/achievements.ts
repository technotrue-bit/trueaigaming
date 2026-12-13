import type { Game } from './games';
import { createAchievementWatcher, popUps, readSeen, rememberSeen } from './shared/achievements.mjs';
import { PLAY_TIME_GAMES } from './shared/player-stats.mjs';

export interface Achievements {
  /** The play clock's seconds counted in this visit so far (play-time.ts). */
  played(seconds: number): void;
}

/**
 * Achievement pop-ups while playing, like a console's: the moment a game save or the play clock earns a badge, a
 * toast slides in on top of the game (achievement-toast.ts), inside the stage so it shows in full screen and in the
 * game page's card too. Only with accounts switched on and signed in, only for games that feed a badge, and only
 * while the visit is live (not a preview behind a game page). Badges already earned when the game started are never
 * announced (shared/achievements.mjs). The game itself is never told and needs no changes.
 */
export function startAchievements(game: Game, frame: HTMLIFrameElement, mount: HTMLElement, isLive: () => boolean): Achievements {
  const off: Achievements = { played() {} };
  if (import.meta.env.VITE_SUBMISSIONS_ENABLED !== 'true') return off;
  const feedsBadges = PLAY_TIME_GAMES.includes(game.id) || game.cloudSave === true;
  if (!feedsBadges) return off;

  const origin = new URL(game.playUrl).origin;
  let watcher: ReturnType<typeof createAchievementWatcher> | null = null;
  let userId = '';
  /** Saves that came before the account's rows were read: only the newest matters, it holds everything. */
  let earlySave: { data: unknown } | null = null;
  let earlySeconds = 0;
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();

  function announce(badges: ReturnType<NonNullable<typeof watcher>['save']>): void {
    // Another tab of this game may have announced one of these since this visit began.
    const before = new Set(readSeen(storage, userId));
    badges = badges.filter((b) => !before.has(b.id));
    if (!badges.length) return;
    rememberSeen(storage, userId, badges.map((b) => b.id));
    const { shown, more } = popUps(badges);
    void import('./achievement-toast')
      .then(({ showAchievements }) => showAchievements(mount, shown, more))
      .catch((err) => console.warn('Achievement pop-up could not show.', err));
  }

  // Listen at once, so a save sent while the rows load is kept.
  if (game.cloudSave) {
    window.addEventListener('message', (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin) return;
      const msg = event.data as { type?: unknown; game?: unknown; data?: unknown } | null;
      if (!msg || msg.type !== 'tag:save' || msg.game !== game.id) return;
      if (typeof msg.data !== 'object' || msg.data === null || Array.isArray(msg.data)) return;
      if (!isLive()) return;
      if (watcher) announce(watcher.save(msg.data));
      else earlySave = { data: msg.data };
    });
  }

  void (async () => {
    const { supabase } = await import('./account/client');
    const { data: auth } = await supabase.auth.getSession();
    userId = auth.session?.user.id ?? '';
    if (!userId) return;
    const [saves, playTime] = await Promise.all([supabase.from('game_saves').select('game_id, data'), supabase.from('play_time').select('game_id, seconds')]);
    // Without the saves there is no telling an old badge from a new one: no pop-ups this visit.
    if (saves.error) throw saves.error;
    watcher = createAchievementWatcher({
      game: game.id,
      saves: (saves.data ?? []) as { game_id: string; data: unknown }[],
      playTime: playTime.error ? null : ((playTime.data ?? []) as { game_id: string; seconds: unknown }[]),
      seen: readSeen(storage, userId),
      today: () => new Date().toISOString().slice(0, 10),
    });
    // What this device announced is now known to the account rows too; keep the list in step.
    rememberSeen(storage, userId, watcher.announced);
    // Set by the listeners while the rows loaded (TypeScript can't see that, hence the casts).
    const early = earlySave as { data: unknown } | null;
    earlySave = null;
    if (early) announce(watcher.save(early.data));
    if ((earlySeconds as number) > 0) announce(watcher.played(earlySeconds));
  })().catch((err) => console.warn('Achievement pop-ups are off for this visit.', err));

  return {
    played(seconds) {
      if (!isLive()) return;
      if (watcher) announce(watcher.played(seconds));
      else earlySeconds = seconds;
    },
  };
}
