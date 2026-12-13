// Holds a game's saves while it only preloads behind a game page, so a game that has not been played can never write
// over a save. Once the visitor presses Play, the held saves go through in order and later ones go straight through.
// A preload the visitor never plays writes nothing.

/** @param {boolean} open whether writes go through from the start (a normal visit) */
export function createWriteGate(open) {
  /** @type {(() => void)[]} */
  let held = [];
  let isOpen = open;
  return {
    /** Runs `write` now, or when the gate opens. */
    run(write) {
      if (isOpen) write();
      else held.push(write);
    },
    /** Opens the gate for good and runs what was held, oldest first. */
    open() {
      if (isOpen) return;
      isOpen = true;
      const now = held;
      held = [];
      for (const write of now) write();
    },
    get isOpen() {
      return isOpen;
    },
  };
}
