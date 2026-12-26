// Makes the preset profile pictures and banners from the games' own art, so players can wear a game character.
// Usage: node scripts/profile-art.mjs
// Writes public/looks/avatars/<id>.webp (256x256) and public/looks/banners/<id>.webp (1200x400). The ids and crops
// match AVATAR_PRESETS and BANNER_PRESETS in src/shared/profile-looks.mjs. Run it again after changing a crop. The
// output is committed, so builds do not need sharp.
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

/** [id, source, centre x, centre y, square side], in the source's 1280x720 pixels. */
const AVATARS = [
  ['mammoth', 'public/media/flag-catch/dozer-mammoth-bulldozer.webp', 635, 330, 330],
  ['axolotl', 'public/media/flag-catch/apache-parrot.webp', 640, 380, 300],
  ['turtle', 'public/media/flag-catch/rally-lion-gameplay.webp', 655, 320, 280],
  ['squishy', 'public/thumbs/squishy-closet.webp', 670, 460, 290],
  ['party-island', 'public/thumbs/super-star-party.webp', 330, 500, 300],
];

/** [id, source, top], each a full-width 3:1 strip of a 1280x720 source. */
const BANNERS = [
  ['flag-pop-island', 'public/media/flag-catch/apache-parrot.webp', 60],
  ['flag-pop-meadow', 'public/media/flag-catch/rally-lion-gameplay.webp', 100],
  ['aurora-beach', 'public/thumbs/squishy-closet.webp', 240],
];

await mkdir('public/looks/avatars', { recursive: true });
await mkdir('public/looks/banners', { recursive: true });

for (const [id, src, x, y, side] of AVATARS) {
  const out = `public/looks/avatars/${id}.webp`;
  await sharp(src)
    .extract({ left: Math.round(x - side / 2), top: Math.round(y - side / 2), width: side, height: side })
    .resize(256, 256)
    .webp({ quality: 82 })
    .toFile(out);
  console.log(`Saved ${out}`);
}

for (const [id, src, top] of BANNERS) {
  const out = `public/looks/banners/${id}.webp`;
  await sharp(src).extract({ left: 0, top, width: 1280, height: 427 }).resize(1200, 400).webp({ quality: 78 }).toFile(out);
  console.log(`Saved ${out}`);
}
