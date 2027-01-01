// Preview branch only, never merged: builds the games' own claude/smooth-loading branches into this preview and points
// the games list at them, so the site and the games can be tried together before any of it is live.
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REF = 'claude/smooth-loading';
// The commits this preview holds; the build stops if a branch has moved on, so what was tried is what was measured.
const AT = { 'flag-catch': 'd2c0031', 'squishy-closet': 'd373f97', 'super-star-party': '96e3e52' };
const GAMES = { 'flag-catch': 'Flag-Catch', 'squishy-closet': 'Squishy-closet', 'super-star-party': 'super-star-party' };
const host = process.env.VERCEL_URL;
if (!host || process.env.VERCEL_ENV === 'production') throw new Error('Only for a preview on Vercel.');

// Built as they are for the live site (Aurora's World locks its full game in its own previews).
const env = { ...process.env, VERCEL_ENV: 'production' };
const run = (cmd, cwd) => execSync(cmd, { cwd, env, stdio: 'inherit' });
const list = JSON.parse(readFileSync('public/games.json', 'utf8'));
for (const [id, repo] of Object.entries(GAMES)) {
  const dir = mkdtempSync(join(tmpdir(), 'game-'));
  run(`git clone -q --depth 1 --branch ${REF} https://github.com/technotrue-bit/${repo} ${dir}`);
  const at = execSync('git rev-parse HEAD', { cwd: dir, encoding: 'utf8' }).trim();
  if (!at.startsWith(AT[id])) throw new Error(`${id} is at ${at}, not ${AT[id]}.`);
  run('npm ci --no-audit --no-fund --include=dev', dir);
  run('npx vite build', dir);
  cpSync(join(dir, 'dist'), `public/preview-games/${id}`, { recursive: true });
  rmSync(dir, { recursive: true, force: true });
  const games = Array.isArray(list) ? list : list.games;
  games.find((g) => g.id === id).playUrl = `https://${host}/preview-games/${id}/index.html`;
}
writeFileSync('public/games.json', JSON.stringify(list, null, 2));
