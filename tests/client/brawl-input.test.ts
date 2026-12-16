// T023: skill input (R2, FR-012, FR-032): a jab pressed during the cooldown is held and sent once readyAt has passed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUFFER_MS, createBrawlInput, cycle, flashTimer, pushOf, SKILL_DIRS, SKILL_KEYS, skillDir, touchPush, withSide } from '../../src/client/brawl/input.ts';
import type { Dir } from '../../src/core/brawl/moves.ts';

let server = 0;
let readyAt = 0;
let sent: object[] = [];
let shown: string[] = [];
const input = () =>
  createBrawlInput({ send: (m) => sent.push(m), serverNow: () => server, readyAt: () => readyAt, show: (k) => shown.push(k) });

beforeEach(() => {
  vi.useFakeTimers();
  [server, readyAt, sent, shown] = [1000, 0, [], []];
});
afterEach(() => vi.useRealTimers());

describe('brawl input', () => {
  it('sends a jab at once with a fresh nonce and shows it before the server answers; a throw right after is buffered', () => {
    const i = input();
    i.press('jab');
    i.press('throw');
    expect(sent).toEqual([{ t: 'skill', k: 'jab', d: 'none', nonce: 's1' }]);
    server = 1350;
    vi.advanceTimersByTime(350);
    expect(sent).toEqual([
      { t: 'skill', k: 'jab', d: 'none', nonce: 's1' },
      { t: 'skill', k: 'throw', d: 'none', nonce: 's2' },
    ]);
    expect(shown).toEqual(['jab', 'throw']);
  });

  it('holds one jab pressed during the cooldown and sends it when readyAt has passed', () => {
    const i = input();
    readyAt = 1300;
    i.press('jab');
    i.press('jab');
    expect(sent).toEqual([]);
    server = 1299;
    vi.advanceTimersByTime(299);
    expect(sent).toEqual([]);
    server = 1300;
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([{ t: 'skill', k: 'jab', d: 'none', nonce: 's1' }]);
    expect(shown).toEqual(['jab']);
  });

  it('a second jab pressed before the first swing comes back is held for the jab cooldown, not sent at once (PR #87 review)', () => {
    const i = input();
    i.press('jab');
    i.press('jab');
    expect(sent).toEqual([{ t: 'skill', k: 'jab', d: 'none', nonce: 's1' }]);
    server = 1289;
    vi.advanceTimersByTime(289);
    expect(sent).toHaveLength(1);
    server = 1290;
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([
      { t: 'skill', k: 'jab', d: 'none', nonce: 's1' },
      { t: 'skill', k: 'jab', d: 'none', nonce: 's2' },
    ]);
  });

  it('smash charges between press (hold) and release (skill); guard and roll pass through', () => {
    const i = input();
    i.press('smash');
    i.release('smash');
    i.guard(true);
    i.guard(false);
    i.roll([0, 1]);
    expect(sent).toEqual([
      { t: 'hold', k: 'smash' },
      { t: 'skill', k: 'smash', d: 'none', nonce: 's1' },
      { t: 'guard', on: true },
      { t: 'guard', on: false },
      { t: 'roll', d: [0, 1] },
    ]);
  });

  it('input buffer: a move pressed within BUFFER_MS of readyAt goes at readyAt, the latest press wins (J J K)', () => {
    const i = input();
    readyAt = 1000 + BUFFER_MS;
    i.press('special', 'fwd');
    i.press('smash', 'up');
    expect(sent).toEqual([]);
    server = readyAt;
    vi.advanceTimersByTime(BUFFER_MS);
    expect(sent).toEqual([{ t: 'skill', k: 'smash', d: 'up', nonce: 's1' }]);
    // a charged smash let go just before readyAt is buffered too
    server = 3000;
    readyAt = server + 100;
    i.press('smash');
    i.release('smash');
    expect(sent).toHaveLength(2); // only the hold
    server = readyAt;
    vi.advanceTimersByTime(100);
    expect(sent.at(-1)).toEqual({ t: 'skill', k: 'smash', d: 'none', nonce: 's2' });
  });

  it('input buffer: a move pressed earlier than BUFFER_MS before readyAt goes at once (the server answers) and keeps a held jab', () => {
    const i = input();
    readyAt = 1000 + BUFFER_MS + 1;
    i.press('jab');
    i.press('throw');
    expect(sent).toEqual([{ t: 'skill', k: 'throw', d: 'none', nonce: 's1' }]);
    server = 2000;
    vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toMatchObject({ k: 'jab' });
  });

  it('dispose drops a held jab', () => {
    const i = input();
    readyAt = 1300;
    i.press('jab');
    i.dispose();
    server = 2000;
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([]);
  });
});


// 006 T015 (FR-001·003·004, R3): direction + four buttons on every screen. The server turns {k, d} into a move (moveOf).
describe('direction + four buttons (006 US1)', () => {
  it('PC keys: J K L O are the four buttons, Q and C the held up and down (R3)', () => {
    expect(SKILL_KEYS).toEqual({ jab: 'KeyJ', smash: 'KeyK', throw: 'KeyL', special: 'KeyO', up: 'KeyQ', down: 'KeyC' });
  });

  it('sends the direction held at the press with each button', () => {
    const i = input();
    // each press after the last move's cooldown, so none is buffered
    i.press('jab', 'down');
    server += 1000;
    i.press('throw', 'fwd');
    server += 1000;
    i.press('special', 'up');
    expect(sent).toEqual([
      { t: 'skill', k: 'jab', d: 'down', nonce: 's1' },
      { t: 'skill', k: 'throw', d: 'fwd', nonce: 's2' },
      { t: 'skill', k: 'special', d: 'up', nonce: 's3' },
    ]);
    expect(shown).toEqual(['jab', 'throw', 'special']);
  });

  it('up or down + smash goes at once without hold, and its release sends nothing more (R3)', () => {
    const i = input();
    i.press('smash', 'up');
    i.release('smash');
    server += 1000;
    i.press('smash', 'down');
    i.release('smash');
    expect(sent).toEqual([
      { t: 'skill', k: 'smash', d: 'up', nonce: 's1' },
      { t: 'skill', k: 'smash', d: 'down', nonce: 's2' },
    ]);
  });

  it('a charge whose release was dropped (let go while flying) does not add a plain smash after up + smash (PR #122 review)', () => {
    const i = input();
    i.press('smash'); // hold; the release is forgotten while flying
    i.press('smash', 'up');
    i.release('smash');
    expect(sent).toEqual([
      { t: 'hold', k: 'smash' },
      { t: 'skill', k: 'smash', d: 'up', nonce: 's1' },
    ]);
  });

  it('a jab held through the cooldown keeps the direction of its press', () => {
    const i = input();
    readyAt = 1300;
    i.press('jab', 'down');
    server = 1300;
    vi.advanceTimersByTime(300);
    expect(sent).toEqual([{ t: 'skill', k: 'jab', d: 'down', nonce: 's1' }]);
  });

  it('any skill holds back the next jab for at least the jab cooldown (one readyAt, 006 data-model)', () => {
    const i = input();
    i.press('throw');
    i.press('jab');
    expect(sent).toHaveLength(1);
    server = 1350;
    vi.advanceTimersByTime(350);
    expect(sent).toHaveLength(2);
  });

  it('3D: up and down come first, then forward / back by the dot of the move input and the facing (≥ 0.5 / ≤ −0.5)', () => {
    const facing: [number, number] = [0, 1];
    const at = (move: [number, number] | null, up = false, down = false) => skillDir({ up, down, move, facing });
    expect(at(null)).toBe('none');
    expect(at([0, 1], true)).toBe('up');
    expect(at([0, 1], false, true)).toBe('down');
    expect(at(null, true, true)).toBe('up');
    expect(at([0, 3])).toBe('fwd');
    expect(at([Math.sqrt(3), 1])).toBe('fwd'); // 60°: dot 0.5
    expect(at([1, 0.99 / Math.sqrt(3)])).toBe('none'); // just over 60°
    expect(at([1, 0])).toBe('none');
    expect(at([-Math.sqrt(3), -1])).toBe('back');
    expect(at([0, -0.2])).toBe('back');
  });

  it('touch: past half the button size up or down, else none (FR-004)', () => {
    expect(pushOf(-29, 56)).toBe('up');
    expect(pushOf(29, 56)).toBe('down');
    expect(pushOf(28, 56)).toBe('none');
    expect(pushOf(-28, 56)).toBe('none');
  });

  it('touch: a push past the line within 0.1 s decides at once; none at the frame after 0.1 s or at an earlier release', () => {
    const got: Dir[] = [];
    const a = touchPush(56, (d) => got.push(d));
    a.move(-10);
    vi.advanceTimersByTime(50);
    a.move(-30);
    expect(got).toEqual(['up']);
    a.move(30);
    a.end();
    vi.advanceTimersByTime(100);
    expect(got).toEqual(['up']);

    // The browser hands pointermove over with the next frame: a push that comes with the frame after 0.1 s still counts.
    const b = touchPush(56, (d) => got.push(d));
    vi.advanceTimersByTime(100);
    expect(got).toEqual(['up']);
    b.move(40);
    expect(got).toEqual(['up', 'down']);

    const c = touchPush(56, (d) => got.push(d));
    vi.advanceTimersByTime(100 + 20);
    c.move(40); // too late: the press already went as none
    expect(got).toEqual(['up', 'down', 'none']);

    const e = touchPush(56, (d) => got.push(d));
    e.end();
    vi.advanceTimersByTime(200);
    expect(got).toEqual(['up', 'down', 'none', 'none']);
  });

  it('touch: up or down from the push, else forward / back from the joystick like the PC (FR-004, PR #122 review)', () => {
    expect(withSide('up', 'fwd')).toBe('up');
    expect(withSide('down', 'back')).toBe('down');
    expect(withSide('none', 'fwd')).toBe('fwd');
    expect(withSide('none', 'back')).toBe('back');
    expect(withSide('none', 'none')).toBe('none');
  });

  it('2D: the skill direction cycles none → fwd → up → down → none (FR-004)', () => {
    expect(SKILL_DIRS).toEqual(['none', 'fwd', 'up', 'down']);
    expect(cycle(SKILL_DIRS, 'down')).toBe('none');
  });
});

// T056: frames longer than the flash (120 ms on a slow phone) skipped it entirely, and a press handled after the frame's flash check
// read the same performance.now() as that frame.
describe('swing flash', () => {
  it('stays on for its duration, and on at least the next frame however long frames take', () => {
    const f = flashTimer(120);
    f.show(1000);
    expect(f.visible(1000)).toBe(true); // the same instant as the press
    expect(f.visible(1100)).toBe(true);
    expect(f.visible(1130)).toBe(false);
    f.show(2000);
    expect(f.visible(2150)).toBe(true); // a 150 ms frame
    expect(f.visible(2300)).toBe(false);
  });
});
