// Skill input (R2, FR-012, FR-032; 006 FR-001·004, R3): a button with the direction held at the press turns into brawl messages;
// the server picks the move (moveOf). The screen shows the swing at once (show) and the server's swing confirms it. A jab pressed
// during the cooldown is held and sent once the server clock passes readyAt, or the chain's next hit from its time (006 FR-005).
import type { BrawlMessage } from '../../core/brawl/brawl-session.ts';
import { chainsOn, moveOf, type Button, type Dir } from '../../core/brawl/moves.ts';
import { TUNING } from '../../core/brawl/tuning.ts';

type Chain = { step: number; at: number } | null;
type Deps = { send: (m: BrawlMessage) => void; serverNow: () => number; readyAt: () => number; chain: () => Chain; show: (k: Button) => void };

// 006 R3: the PC keys of the four buttons and the held up and down (C is also crouch).
export const SKILL_KEYS = { jab: 'KeyJ', smash: 'KeyK', throw: 'KeyL', special: 'KeyO', up: 'KeyQ', down: 'KeyC' } as const;

export function createBrawlInput({ send, serverNow, readyAt, chain, show }: Deps) {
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
  // The estimate reads the server clock late (R3), so a jab sent at readyAt by it never arrives early.
  // The chain's next hit goes from the last jab's hit time + its cooldown while the window is open (the server's chainStep), so
  // a branch after jab3 does not wait for the finisher hitstop.
  const jabReady = (d: Dir) => {
    const c = chain();
    const from = c ? c.at + TUNING.skills[`jab${c.step}` as 'jab1'].cooldownMs : 0;
    return c && chainsOn(c.step, moveOf('jab', d, false, c.step)) && serverNow() <= from + TUNING.jabChainMs ? from : readyAt();
  };
  const waitThenJab = (d: Dir) => {
    const wait = Math.max(jabReady(d), guess) - serverNow();
    if (wait <= 0) {
      held = undefined;
      skill('jab', d);
    } else held = setTimeout(() => waitThenJab(d), wait);
  };
  return {
    press(k: Button, d: Dir = 'none') {
      if (k === 'jab') {
        if (held === undefined) waitThenJab(d);
      } else if (k === 'smash' && d !== 'up' && d !== 'down') {
        charge = d;
        send({ t: 'hold', k });
      } else {
        // An up / down smash ends any charge whose release was dropped (let go while flying, PR #122 review).
        if (k === 'smash') charge = null;
        skill(k, d);
      }
    },
    // Up or down + smash went at press without charging (R3), so its release sends nothing.
    release(k: 'smash') {
      if (charge === null) return;
      skill(k, charge);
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

// The move input in world [x, z] as ecctrl reads it: the joystick, else the keys, along the camera's forward [x, z] and its
// right. The held input, not the body's speed, so forward + jab in one frame and during my hitstop still reads (PR #122 review).
type Keys = { forward: boolean; backward: boolean; leftward: boolean; rightward: boolean };
export function moveInput(k: Keys, stick: { active: boolean; x: number; y: number }, [fx, fz]: [number, number]): [number, number] | null {
  const [f, r] = stick.active ? [stick.y, stick.x] : [+k.forward - +k.backward, +k.rightward - +k.leftward];
  return f || r ? [fx * f - fz * r, fz * f + fx * r] : null;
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
