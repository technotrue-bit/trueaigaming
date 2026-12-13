// The physics behind swiping between a game's card and the game (src/game-page.ts): a spring that carries on from the
// finger's own speed when it lets go, where that speed is going to take the swipe, and how fast the finger was moving.
// Pure functions, no DOM, so they can be tested (scripts/swipe-motion.test.mjs).
//
// Units are the caller's: the game page moves a progress from 0 (the card) to 1 (the game on the whole screen) and
// gives speeds in progress per second.

/**
 * A spring from `from` to `to`, starting at `velocity`.
 *
 * @param {{ from: number, to: number, velocity?: number, response?: number, damping?: number, restDelta?: number, restSpeed?: number }} o
 *   response: seconds for one swing; smaller is stiffer and quicker. damping: 1 settles without bouncing past `to`,
 *   below 1 bounces a little, like a drop settling. It counts as settled once it is within restDelta of `to` and
 *   slower than restSpeed.
 * @returns {{ at: (t: number) => number, speedAt: (t: number) => number, duration: number }} t and duration in seconds.
 *   Past duration, at() is exactly `to` and speedAt() is 0.
 */
export function spring({ from, to, velocity = 0, response = 0.4, damping = 1, restDelta = 0.001, restSpeed = 0.01 }) {
  const w0 = (2 * Math.PI) / Math.max(0.01, response);
  const z = Math.max(0, damping);
  const x0 = from - to;
  const v0 = velocity;
  /** @type {(t: number) => number} */ let x;
  /** @type {(t: number) => number} */ let v;
  if (z < 1) {
    const wd = w0 * Math.sqrt(1 - z * z);
    const b = (v0 + z * w0 * x0) / wd;
    x = (t) => Math.exp(-z * w0 * t) * (x0 * Math.cos(wd * t) + b * Math.sin(wd * t));
    v = (t) => Math.exp(-z * w0 * t) * ((b * wd - z * w0 * x0) * Math.cos(wd * t) - (x0 * wd + z * w0 * b) * Math.sin(wd * t));
  } else if (z === 1) {
    const c = v0 + w0 * x0;
    x = (t) => Math.exp(-w0 * t) * (x0 + c * t);
    v = (t) => Math.exp(-w0 * t) * (v0 - w0 * c * t);
  } else {
    const s = Math.sqrt(z * z - 1);
    const r1 = -w0 * (z - s);
    const r2 = -w0 * (z + s);
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;
    x = (t) => c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
    v = (t) => c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t);
  }
  // Settled: the first moment (to the nearest 1/240 s) it stays close and slow. Capped, so a spring never runs long.
  const step = 1 / 240;
  const cap = 3;
  let duration = 0;
  if (Math.abs(x0) > restDelta || Math.abs(v0) > restSpeed) {
    duration = cap;
    for (let t = step; t < cap; t += step) {
      if (Math.abs(x(t)) < restDelta && Math.abs(v(t)) < restSpeed) {
        duration = t;
        break;
      }
    }
  }
  return {
    at: (t) => (t >= duration ? to : to + x(Math.max(0, t))),
    speedAt: (t) => (t >= duration ? 0 : v(Math.max(0, t))),
    duration,
  };
}

/**
 * The spring as frames: its value every 1/fps of a second from the start to the end (the last one exactly at the end,
 * at `to`). Offsets run 0 to 1, for Web Animations keyframes played over spring.duration with linear easing.
 *
 * @param {{ at: (t: number) => number, duration: number }} s
 * @param {number} [fps]
 * @returns {{ offset: number, value: number }[]}
 */
export function frames(s, fps = 60) {
  if (s.duration <= 0) return [{ offset: 0, value: s.at(0) }, { offset: 1, value: s.at(0) }];
  const n = Math.max(2, Math.ceil(s.duration * fps));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * s.duration;
    out.push({ offset: i / n, value: i === n ? s.at(s.duration) : s.at(t) });
  }
  return out;
}

/**
 * Where a swipe let go at `position`, moving at `velocity` per second, would come to rest if it were thrown: a flick
 * carries further than a slow drag let go at the same place. Used to decide which way the swipe goes on release.
 *
 * @param {number} position
 * @param {number} velocity
 * @param {number} [seconds] how long the throw's speed counts for
 */
export function project(position, velocity, seconds = 0.2) {
  return position + velocity * seconds;
}

/**
 * Which end a swipe let go at `position` (0 to 1) goes to, moving at `velocity` (per second) after moving `moved` since
 * it began. A clear flick goes the way it was flicked, however short (past a twitch); otherwise it goes wherever its
 * throw would carry it, so a slow drag let go before halfway comes back.
 *
 * @param {number} position
 * @param {number} velocity
 * @param {number} moved
 * @returns {0 | 1}
 */
export function settleTarget(position, velocity, moved, { flick = 1.2, twitch = 0.08 } = {}) {
  if (moved >= twitch && velocity >= flick) return 1;
  if (moved >= twitch && velocity <= -flick) return 0;
  return project(position, velocity) >= 0.5 ? 1 : 0;
}

/**
 * The finger's speed: how far it went over the last `windowMs`, from where it was then (worked out between the
 * positions either side of that moment, so a phone that reports the finger only now and then still gives its speed) to
 * where it is now. A finger that slows or pauses before letting go throws less, and one held still throws nothing.
 *
 * @param {number} [windowMs]
 */
export function createVelocity(windowMs = 100) {
  /** @type {{ t: number, x: number }[]} */
  let points = [];
  return {
    /** Forget everything (a new touch). */
    reset() {
      points = [];
    },
    /** @param {number} x position @param {number} t time in ms */
    add(x, t) {
      points.push({ x, t });
      // Keep one position from before the window, to work out where the finger was as the window starts.
      while (points.length > 2 && t - points[1].t > windowMs) points.shift();
    },
    /**
     * Speed in units per second at time `now` (ms).
     * @param {number} now
     */
    speed(now) {
      if (points.length < 2) return 0;
      const last = points[points.length - 1];
      const from = now - windowMs;
      if (last.t <= from) return 0;
      const i = points.findIndex((p) => p.t >= from);
      let x0 = points[0].x;
      let t0 = points[0].t;
      if (i > 0) {
        const a = points[i - 1];
        const b = points[i];
        x0 = a.x + ((b.x - a.x) * (from - a.t)) / (b.t - a.t || 1);
        t0 = from;
      }
      const dt = Math.max(now, last.t) - t0;
      return dt > 0 ? ((last.x - x0) / dt) * 1000 : 0;
    },
  };
}

/**
 * Pulling past an end: the further past it, the less it gives, like stretching something elastic. Returns how far it
 * shows past the end for `over` past it, never more than `limit`.
 *
 * @param {number} over
 * @param {number} limit
 */
export function rubberBand(over, limit) {
  if (over <= 0 || limit <= 0) return 0;
  return limit * (1 - 1 / (1 + over / limit));
}
