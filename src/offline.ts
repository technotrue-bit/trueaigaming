import { el, type Game } from './games';

/**
 * Keeping a bought game on the device, to play offline. A paid game the player owns plays from the site's own copy
 * of it (/g/<id>/, which vercel.json passes through to the game's site), so this site's service worker (public/sw.js)
 * can keep its files. The worker is only registered when a buyer asks for the offline copy, and with a connection it
 * always takes the newest files from the network, so updates arrive on their own and cost nothing.
 *
 * Installing is the browser's own step: Chrome and Edge (computers and Android) offer an Install button, and on
 * iPhone and iPad it is Share, then Add to Home Screen. The installed app opens this arcade, offline included.
 */

/** Games with a copy on this site: the id, and the site vercel.json passes /g/<id>/ through to. */
export const OFFLINE_COPIES: Readonly<Record<string, string>> = Object.freeze({
  'flag-catch': 'https://flag-catch.vercel.app',
});

const SAVED_PREFIX = 'tag:offline:';

/** The game, playing from this site's copy when it has one. */
export function withLocalCopy(game: Game, origin: string = location.origin): Game {
  if (!(game.id in OFFLINE_COPIES)) return game;
  return { ...game, playUrl: `${origin}/g/${game.id}/` };
}

export function canKeepOffline(game: Game): boolean {
  return game.id in OFFLINE_COPIES && 'serviceWorker' in navigator && typeof caches !== 'undefined' && window.isSecureContext;
}

function isSaved(id: string): boolean {
  try {
    return localStorage.getItem(SAVED_PREFIX + id) !== null;
  } catch {
    return false;
  }
}

function markSaved(id: string, saved: boolean): void {
  try {
    if (saved) localStorage.setItem(SAVED_PREFIX + id, String(Date.now()));
    else localStorage.removeItem(SAVED_PREFIX + id);
  } catch {
    /* Private mode. */
  }
}

/** The install prompt Chrome and Edge offer, held until the player presses Install. */
let installPrompt: (Event & { prompt: () => Promise<void> }) | null = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event as Event & { prompt: () => Promise<void> };
});

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

interface SaveResult {
  ok: boolean;
  files?: number;
  bytes?: number;
}

/** Asks the service worker to save (or drop) the arcade and the game's copy. */
async function askWorker(type: 'tag:offline-save' | 'tag:offline-remove', id: string): Promise<SaveResult> {
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const worker = reg.active ?? reg.waiting ?? reg.installing;
  if (!worker) return { ok: false };
  const game = `/g/${id}/`;
  return new Promise((resolve) => {
    const done = (result: SaveResult) => {
      navigator.serviceWorker.removeEventListener('message', onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; game?: unknown; files?: unknown; bytes?: unknown } | null;
      if (!data || data.game !== game) return;
      if (data.type === 'tag:offline-saved') done({ ok: true, files: Number(data.files), bytes: Number(data.bytes) });
      else if (data.type === 'tag:offline-failed') done({ ok: false });
      else if (data.type === 'tag:offline-removed') done({ ok: true });
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    worker.postMessage({ type, game });
    setTimeout(() => done({ ok: false }), 120_000);
  });
}

const megabytes = (bytes = 0) => `${Math.max(1, Math.round(bytes / 1_048_576))} MB`;

/** How to install, in this browser. */
function installHelp(): Node[] {
  if (isStandalone()) return [el('p', {}, "You're in the app, so this game now opens here even with no connection.")];
  if (installPrompt) {
    const install = el('button', { class: 'btn btn-primary', type: 'button' }, 'Install TrueAIGaming');
    install.addEventListener('click', () => {
      void installPrompt?.prompt();
      installPrompt = null;
      install.disabled = true;
    });
    return [install, el('p', { class: 'offline-note' }, 'It opens like any other app, and your bought games play offline.')];
  }
  if (isApple()) {
    return [
      el('p', {}, 'To put it on your home screen: tap Share, then Add to Home Screen.'),
      el('p', { class: 'offline-note' }, 'Open TrueAIGaming from your home screen and sign in there once. Your games then play offline.'),
    ];
  }
  return [el('p', {}, "To install it, choose Install or Add to Home Screen in your browser's menu.")];
}

/**
 * Shows the Play offline button for a bought game, and keeps a saved copy up to date when there is a connection.
 * `button` is the play page's hidden control; `mount` holds the panel.
 */
export function offerOffline(game: Game, button: HTMLButtonElement, mount: HTMLElement): void {
  if (!canKeepOffline(game)) return;
  button.hidden = false;
  // Saved before: bring the copy up to date in the background, so new files are there next time it's offline.
  if (isSaved(game.id) && navigator.onLine) void askWorker('tag:offline-save', game.id).catch(() => {});

  button.addEventListener('click', () => {
    mount.querySelector('.offline-panel')?.remove();
    const status = el('p', { class: 'offline-status', role: 'status' });
    const body = el('div', { class: 'offline-body' });
    const close = el('button', { class: 'btn btn-link', type: 'button' }, 'Close');
    const panel = el(
      'div',
      { class: 'offline-panel', role: 'dialog', 'aria-label': `Play ${game.name} offline` },
      el('h2', {}, `Play ${game.name} offline`),
      body,
      status,
      close,
    );
    close.addEventListener('click', () => panel.remove());

    const showSaved = () => {
      const remove = el('button', { class: 'btn btn-link', type: 'button' }, 'Remove from this device');
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        await askWorker('tag:offline-remove', game.id).catch(() => null);
        markSaved(game.id, false);
        status.textContent = 'Removed. It still plays here whenever you have a connection.';
        showSave();
      });
      body.replaceChildren(
        el('p', {}, `${game.name} is saved on this device. It updates by itself whenever you're online, for free.`),
        ...installHelp(),
        remove,
      );
    };
    const showSave = () => {
      const save = el('button', { class: 'btn btn-primary', type: 'button' }, 'Save on this device');
      save.addEventListener('click', async () => {
        if (!navigator.onLine) {
          status.textContent = 'Connect to the internet to save it.';
          return;
        }
        save.disabled = true;
        status.textContent = 'Saving…';
        void navigator.storage?.persist?.().catch(() => false);
        const result = await askWorker('tag:offline-save', game.id).catch(() => ({ ok: false }) as SaveResult);
        if (!result.ok) {
          save.disabled = false;
          status.textContent = "It didn't save. Check your connection and try again.";
          return;
        }
        markSaved(game.id, true);
        status.textContent = `Saved (${megabytes(result.bytes)}).`;
        showSaved();
      });
      body.replaceChildren(
        el('p', {}, `Keep ${game.name} on this device and it plays with no connection. Online play with friends still needs one.`),
        save,
      );
    };
    if (isSaved(game.id)) showSaved();
    else showSave();
    mount.append(panel);
  });
}
