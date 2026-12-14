// Skill input (R2, FR-012, FR-032; 006 FR-001·004, R3): a button with the direction held at the press turns into brawl messages;
// the server picks the move (moveOf). The screen shows the swing at once (show) and the server's swing confirms it. A jab pressed
// during the cooldown, or another move pressed within BUFFER_MS of its end, is held and sent once the server clock passes readyAt.
import type { BrawlMessage } from '../../core/brawl/brawl-session.ts';
import type { Button, Dir } from '../../core/brawl/moves.ts';
import { TUNING } from '../../core/brawl/tuning.ts';

type Deps = { send: (m: BrawlMessage) => void; serverNow: () => number; readyAt: () => number; show: (k: Button) => void };

// 006 R3: the PC keys of the four buttons and the held up and down (C is also crouch).
export const SKILL_KEYS = { jab: 'KeyJ', smash: 'KeyK', throw: 'KeyL', special: 'KeyO', up: 'KeyQ', down: 'KeyC' } as const;

// How long before readyAt a non-jab press is still kept and sent at readyAt (the input buffer): about a jab's cooldown, so J J K
// pressed quickly still lands the smash as the 3rd hit. The server judges the move when it arrives, as for any press.
export const BUFFER_MS = 400;

export function createBrawlInput({ send, serverNow, readyAt, show }: Deps) {
  let nonce = 0;
  let held: ReturnType<typeof setTimeout> | undefined;
  // The direction of a plain smash being charged, sent on release; null when none is charging.
  let charge: Dir | null = null;
  // Until my swing brings readyAt, the earliest the next move can be: the shortest cooldown (a jab's) with no hitstop. The
  // estimate reads the server clock late, so this never runs ahead of the server's readyAt.
  let guess = -Infinity;
  const skill = (k: Button, d: Dir) => {
    show(k);
    guess = serverNow() + TUNING.skills.jab1.cooldownMs;
    send({ t: 'skill', k, d, nonce: `s${++nonce}` });
  };
  // The estimate reads the server clock late (R3), so a move sent at readyAt by it never arrives early.
  const wait = () => Math.max(readyAt(), guess) - serverNow();
  const later = (k: Button, d: Dir) => {
    const ms = wait();
    if (ms <= 0) {
      held = undefined;
      skill(k, d);
    } else held = setTimeout(() => later(k, d), ms);
  };
  // One held move at a time. A jab pressed in the cooldown always waits for readyAt; any other move pressed within BUFFER_MS of
  // it is buffered the same way (the combo's next input, e.g. a smash right after the 2nd jab), and the latest press wins.
  const queue = (k: Button, d: Dir) => {
    if (k === 'jab' && held !== undefined) return; // the held one keeps the direction of its press
    if (k !== 'jab' && wait() > BUFFER_MS) return skill(k, d); // too early for a buffer: the server answers as before
    clearTimeout(held);
    later(k, d);
  };
  return {
    press(k: Button, d: Dir = 'none') {
      if (k === 'jab') queue(k, d);
      else if (k === 'smash' && d !== 'up' && d !== 'down') {
        charge = d;
        send({ t: 'hold', k });
      } else {
        // An up / down smash ends any charge whose release was dropped (let go while flying, PR #122 review).
        if (k === 'smash') charge = null;
        queue(k, d);
      }
    },
    // Up or down + smash went at press without charging (R3), so its release sends nothing.
    release(k: 'smash') {
      if (charge === null) return;
      queue(k, charge);
      charge = null;
    },
    guard(on: boolean) {
      send({ t: 'guard', on });
    },
    roll(d: [number, number]) {
      send({ t: 'roll', d });
    },
    dispose() {
      clearTimeout(held);
    },
  };
}
export type BrawlInput = ReturnType<typeof createBrawlInput>;

// 006 R3: up and down are held keys; forward and back are the move input against the facing (spec Assumptions).
export function skillDir({ up, down, move, facing }: { up: boolean; down: boolean; move: [number, number] | null; facing: [number, number] }): Dir {
  if (up) return 'up';
  if (down) return 'down';
  const n = move && Math.hypot(...move) * Math.hypot(...facing);
  if (!move || !n) return 'none';
  const dot = (move[0] * facing[0] + move[1] * facing[1]) / n;
  return dot >= TUNING.skillDir.dot ? 'fwd' : dot <= -TUNING.skillDir.dot ? 'back' : 'none';
}

// 006 FR-004: a touch pushed up or down past pushFraction of the button size (screen y grows down).
export const pushOf = (dy: number, size: number): Dir => (Math.abs(dy) <= size * TUNING.touch.pushFraction ? 'none' : dy < 0 ? 'up' : 'down');

// The browser hands pointermove to the page with the next frame, so a push made within holdMs can arrive after it.
const nextFrame = (f: () => void) => (globalThis.requestAnimationFrame ?? setTimeout)(f);

// 006 R3: one skill button press on a touch screen. Decided by the first push past the line within holdMs, else none at the
// first frame after holdMs or at a release before it.
export function touchPush(size: number, decide: (d: Dir) => void) {
  let done = false;
  const finish = (d: Dir) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    decide(d);
  };
  const timer = setTimeout(() => nextFrame(() => finish('none')), TUNING.touch.holdMs);
  return {
    move(dy: number) {
      const d = pushOf(dy, size);
      if (d !== 'none') finish(d);
    },
    end: () => finish('none'),
  };
}

// 006 FR-004: on a touch screen up and down come from the push, forward and back from the joystick (side, as skillDir reads it).
export const withSide = (push: Dir, side: Dir): Dir => (push === 'none' ? side : push);

// 006 FR-004: the 2D screen's skill direction, cycled by one button and held (precedent 2026-11-24-2d-held-direction).
export const SKILL_DIRS = ['none', 'fwd', 'up', 'down'] as const satisfies readonly Dir[];

// US3 (FR-015a): the block kind and target height chosen on this screen, cycled by a key or a button.
export const BLOCK_KINDS = ['dirt', 'stone'] as const;
export const HEIGHTS = [0, 1, -1] as const;
export const cycle = <T,>(list: readonly T[], v: T): T => list[(list.indexOf(v) + 1) % list.length];

// FR-032: my swing flash, from show() for durationMs and on at least the next frame, however long frames take (T056).
export function flashTimer(durationMs: number) {
  let at = -Infinity;
  let pending = false;
  return {
    show(now: number) {
      [at, pending] = [now, true];
    },
    // Once per frame.
    visible(now: number) {
      const on = pending || now - at < durationMs;
      pending = false;
      return on;
    },
  };
}
