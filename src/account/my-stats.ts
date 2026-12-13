import { renderStats } from '../profile/stats-view';
import { summarize } from '../shared/player-stats.mjs';
import { supabase } from './client';

const byId = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

let bound = false;

/**
 * The signed-in player's own stats and badges on the account page, every badge with its progress, and the switch for
 * showing them on the public profile. Read with the player's own session: game_saves and play_time return only their
 * rows under row-level security. Stats are extra: if they cannot be read the section stays hidden, and if only the
 * play time or the switch cannot be read (before the 0006 migration runs) the rest still shows.
 */
export async function showMyStats(handle: string): Promise<void> {
  const section = byId<HTMLElement>('my-stats');
  const body = byId<HTMLElement>('my-stats-body');
  const toggleRow = byId<HTMLElement>('show-stats-row');
  const toggle = byId<HTMLInputElement>('show-stats');
  const status = byId<HTMLElement>('stats-status');
  const link = byId<HTMLAnchorElement>('public-profile');
  if (!section || !body) return;
  try {
    const { data: auth } = await supabase.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) return;
    const [saves, playTime, profile] = await Promise.all([
      supabase.from('game_saves').select('game_id, data'),
      supabase.from('play_time').select('game_id, seconds'),
      supabase.from('profiles').select('show_stats').eq('id', userId).maybeSingle(),
    ]);
    if (saves.error) throw saves.error;
    const stats = summarize({
      saves: (saves.data ?? []) as { game_id: string; data: unknown }[],
      playTime: playTime.error ? [] : ((playTime.data ?? []) as { game_id: string; seconds: unknown }[]).map((r) => ({ game_id: r.game_id, seconds: Number(r.seconds) })),
      today: new Date().toISOString().slice(0, 10),
    });
    renderStats(body, stats, { lockedToo: true });
    if (link) link.href = `/u/${encodeURIComponent(handle)}`;
    const shown = (profile.data as { show_stats?: unknown } | null)?.show_stats;
    if (toggle && toggleRow && !profile.error && typeof shown === 'boolean') {
      toggle.checked = shown;
      toggleRow.hidden = false;
      if (!bound) {
        bound = true;
        toggle.addEventListener('change', () => void saveToggle(userId, toggle, status));
      }
    }
    section.hidden = false;
  } catch (err) {
    console.warn('Stats could not be read.', err);
  }
}

async function saveToggle(userId: string, toggle: HTMLInputElement, status: HTMLElement | null): Promise<void> {
  const want = toggle.checked;
  toggle.disabled = true;
  if (status) status.textContent = 'Saving…';
  try {
    const { error } = await supabase.from('profiles').update({ show_stats: want }).eq('id', userId);
    if (error) throw error;
    if (status) status.textContent = want ? 'Your stats show on your public profile.' : 'Your stats are hidden from your public profile.';
  } catch {
    toggle.checked = !want;
    if (status) status.textContent = 'Could not save that, try again.';
  } finally {
    toggle.disabled = false;
  }
}
