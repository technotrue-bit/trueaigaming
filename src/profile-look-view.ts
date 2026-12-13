import { avatarInitial, lookSource } from './shared/profile-looks.mjs';

/**
 * Draws a profile's banner and profile picture into the .look-banner and .look-avatar boxes (styles in style.css). Used
 * by the public profile and the account page's preview, so both look the same. Only values that lookSource knows become
 * pictures: anything else falls back to the plain look, so a stored value can never point an <img> somewhere unexpected.
 * The pictures are decorative here (the name is right beside them), so their alt text is empty.
 */

const GRADIENT_PREFIX = 'look-gradient-';

function clearGradient(box: HTMLElement): void {
  for (const name of [...box.classList]) if (name.startsWith(GRADIENT_PREFIX)) box.classList.remove(name);
}

function picture(src: string): HTMLImageElement {
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  img.src = src;
  return img;
}

export function drawBanner(box: HTMLElement, value: unknown): void {
  clearGradient(box);
  const source = lookSource('banner', value);
  if (source?.type === 'image') {
    const img = picture(source.src);
    // A picture that fails to load (such as an upload that was removed) leaves the plain strip, not a broken icon.
    img.addEventListener('error', () => img.remove(), { once: true });
    box.replaceChildren(img);
    return;
  }
  box.replaceChildren();
  if (source?.type === 'gradient') box.classList.add(`${GRADIENT_PREFIX}${source.id}`);
}

export function drawAvatar(box: HTMLElement, value: unknown, displayName: string | null | undefined, handle: string): void {
  const initial = avatarInitial(displayName, handle);
  const source = lookSource('avatar', value);
  if (source?.type === 'image') {
    const img = picture(source.src);
    img.addEventListener('error', () => box.replaceChildren(initial), { once: true });
    box.replaceChildren(img);
    return;
  }
  box.replaceChildren(initial);
}
