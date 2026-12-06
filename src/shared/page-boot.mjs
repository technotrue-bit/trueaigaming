// @ts-check
// Shared page start: handlers first, then the load, with throws turned into a notice instead of a dead page.
// Account, submit and the other entry scripts all go through bootPage so a missing config or a missing
// element cannot skip Try again or native-submit guards.

/**
 * Starts a page so handlers exist before any load that can throw, and so a throw becomes a notice
 * instead of killing the rest of the module.
 *
 * `bind` runs first, each function on its own, so one missing element cannot skip the rest (retry,
 * native-submit guards). `setup` registers the remaining handlers. `start` loads session or data.
 * Failures in any step call `onError` and do not throw out to the module. `start` still runs after
 * a `setup` throw, so a session load can show Try again.
 *
 * @param {object} options
 * @param {Array<() => void>} [options.bind]
 * @param {() => void} [options.setup]
 * @param {() => void | Promise<void>} [options.start]
 * @param {(error: unknown) => void} options.onError
 * @returns {Promise<void>}
 */
export function bootPage({ bind = [], setup, start, onError }) {
  for (const step of bind) {
    try {
      step();
    } catch (error) {
      quiet(onError, error);
    }
  }
  try {
    setup?.();
  } catch (error) {
    quiet(onError, error);
  }
  if (!start) return Promise.resolve();
  return Promise.resolve()
    .then(() => start())
    .catch((error) => quiet(onError, error));
}

/**
 * After a load that may have put an error in `notice`, run `show` only when the notice is still
 * hidden, so a success line cannot replace Try again.
 *
 * @param {{ hidden?: unknown } | null | undefined} notice
 * @param {() => void} show
 */
export function showWhenClear(notice, show) {
  if (notice?.hidden) show();
}

/**
 * @param {(error: unknown) => void} onError
 * @param {unknown} error
 */
function quiet(onError, error) {
  try {
    onError(error);
  } catch {
    // onError itself must not kill later binds or start.
  }
}
