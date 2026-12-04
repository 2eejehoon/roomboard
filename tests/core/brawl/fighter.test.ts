import { describe, expect, it } from 'vitest';
import {
  canAct,
  commitSkill,
  facesFront,
  holdSmash,
  inReach,
  isGuarding,
  newFighter,
  setGuard,
  staminaNow,
  takeHit,
  tryRoll,
  trySkill,
  type Fighter,
} from '../../../src/core/brawl/fighter.ts';
import type { Launch } from '../../../src/core/brawl/flight.ts';
import { TUNING } from '../../../src/core/brawl/tuning.ts';

const T = TUNING;
const launch: Launch = { t: 1035, p: [30, 1, 12], v: [0.78, 0, 0], s: 1.3, cause: 'hit' };
const press = (f: Fighter, k: 'jab' | 'smash' | 'throw', now: number) => trySkill(f, k, 'none', false, now, T);
const jabAt = (f: Fighter, now: number, hitstopMs = 35) => {
  const used = press(f, 'jab', now);
  if (used) commitSkill(f, used, now, hitstopMs, T);
  return used;
};

describe('skills (004 FR-007·008·012 as widened by 006 FR-005, data-model readyAt)', () => {
  it('chains jabs 1 → 2 → 3 from each hit time + 350, within 0.4 s; after the 3rd a new jab1 waits for readyAt', () => {
    const f = newFighter(0, T);
    expect(jabAt(f, 0)?.id).toBe('jab1');
    // readyAt = 0 + 35 hitstop + 350; the chain's next hit counts from the hit time (FR-005).
    expect(f.readyAt).toBe(385);
    expect(press(f, 'jab', 349)).toBeNull();
    expect(jabAt(f, 350)?.id).toBe('jab2');
    expect(jabAt(f, 350 + 350 + 400, 150)?.id).toBe('jab3');
    // jab3 hit at 1100 with the finisher hitstop 150: readyAt 1600, so no new jab1 at 1450 (FR-011: 150 + 350).
    expect(press(f, 'jab', 1450)).toBeNull();
    expect(jabAt(f, 1600)?.id).toBe('jab1');
  });

  it('a late jab starts at step 1 again', () => {
    const f = newFighter(0, T);
    jabAt(f, 0);
    expect(jabAt(f, 350 + 401)?.id).toBe('jab1');
  });

  it('a branch after the 3rd hit does not wait for the finisher hitstop; a branch ends the chain', () => {
    const f = newFighter(0, T);
    jabAt(f, 0);
    jabAt(f, 350);
    jabAt(f, 700, 150);
    const push = trySkill(f, 'jab', 'fwd', false, 1050, T)!;
    expect(push.id).toBe('push');
    commitSkill(f, push, 1050, 150, T);
    expect(f.chain).toBeNull();
    expect(press(f, 'jab', 1400)).toBeNull();
    expect(press(f, 'jab', 1550)?.id).toBe('jab1');
  });

  it('a branch after the 2nd hit goes from its hit time + 350 too (FR-006: after the 2nd and the 3rd)', () => {
    const f = newFighter(0, T);
    jabAt(f, 0);
    jabAt(f, 350, 60);
    expect(trySkill(f, 'jab', 'up', false, 699, T)).toBeNull();
    expect(trySkill(f, 'jab', 'up', false, 700, T)?.id).toBe('rise');
    expect(trySkill(f, 'jab', 'down', false, 700, T)?.id).toBe('lowSweep');
  });

  it('only the next jab or a branch skips readyAt: smash, throw, special and a low kick in the chain window wait (FR-005, readyAt)', () => {
    const f = newFighter(0, T);
    jabAt(f, 0, 100);
    // readyAt 450; the chain is open from 350.
    for (const k of ['smash', 'throw', 'special'] as const) expect(trySkill(f, k, 'none', false, 400, T)).toBeNull();
    expect(trySkill(f, 'jab', 'down', false, 400, T)).toBeNull();
    expect(trySkill(f, 'jab', 'down', false, 450, T)?.id).toBe('lowKick');
    expect(press(f, 'throw', 450)?.id).toBe('throw');
  });

  it('ignores a move before readyAt; a whiff waits only the move time (no hitstop)', () => {
    const f = newFighter(0, T);
    jabAt(f, 0, 0);
    expect(f.readyAt).toBe(350);
    expect(press(f, 'smash', 349)).toBeNull();
    expect(press(f, 'smash', 350)).not.toBeNull();
  });

  it('one readyAt for every move: a whiffed smash holds back a jab and a throw too (006 data-model, widens PR #84)', () => {
    const f = newFighter(0, T);
    const smash = press(f, 'smash', 0)!;
    commitSkill(f, smash, 0, 0, T);
    expect(press(f, 'jab', 799)).toBeNull();
    expect(press(f, 'throw', 799)).toBeNull();
    expect(press(f, 'jab', 800)?.id).toBe('jab1');
  });

  it('smash charge runs from hold to the skill, capped at 1 s; no hold is no charge; up + smash does not charge', () => {
    const f = newFighter(0, T);
    holdSmash(f, 100);
    expect(press(f, 'smash', 700)).toEqual({ id: 'smash', chargeMs: 600 });
    expect(f.holdAt).toBeNull();
    holdSmash(f, 1000);
    expect(press(f, 'smash', 4000)?.chargeMs).toBe(1000);
    expect(press(f, 'smash', 5000)?.chargeMs).toBe(0);
    holdSmash(f, 6000);
    expect(trySkill(f, 'smash', 'up', false, 6500, T)).toEqual({ id: 'launcher', chargeMs: 0 });
  });

  it('no throw in the air (nothing happens)', () => {
    expect(trySkill(newFighter(0, T), 'throw', 'none', true, 0, T)).toBeNull();
  });
});

describe('reach and guard arcs', () => {
  it('reaches up to reach + reachSlack in the front half of the facing', () => {
    // facing +x (r = π/2)
    expect(inReach([0, 0, 0], Math.PI / 2, [1.5, 0, 0], 1.2, T)).toBe(true);
    expect(inReach([0, 0, 0], Math.PI / 2, [1.51, 0, 0], 1.2, T)).toBe(false);
    expect(inReach([0, 0, 0], Math.PI / 2, [-1, 0, 0], 1.2, T)).toBe(false);
  });

  it('guards only within 60° either side of the facing (120° front arc)', () => {
    expect(facesFront([0, 0, 0], 0, [0, 0, 1], T)).toBe(true);
    expect(facesFront([0, 0, 0], 0, [Math.sin(Math.PI / 3) - 0.01, 0, Math.cos(Math.PI / 3) + 0.01], T)).toBe(true);
    expect(facesFront([0, 0, 0], 0, [1, 0, 0.1], T)).toBe(false);
    expect(facesFront([0, 0, 0], 0, [0, 0, -1], T)).toBe(false);
  });
});

describe('roll, stamina, hitstun (FR-003, FR-011)', () => {
  it('a roll costs 15 stamina and gives 300 ms of invulnerability; too little stamina is ignored', () => {
    const f = newFighter(0, T);
    for (let i = 0; i < 6; i++) expect(tryRoll(f, 0, T)).toBe(true);
    expect(f.invulnUntil).toBe(300);
    expect(staminaNow(f, 0, T)).toBe(10);
    expect(tryRoll(f, 0, T)).toBe(false);
  });

  it('stamina refills 10 a second up to 100, stored as a value and a time', () => {
    const f = newFighter(0, T);
    tryRoll(f, 0, T);
    expect(staminaNow(f, 1000, T)).toBe(95);
    expect(staminaNow(f, 10_000, T)).toBe(100);
    expect(Object.keys(f)).toContain('staminaAt');
  });

  it('while in hitstun skills, rolls and guarding are refused, but the guard press is recorded', () => {
    const f = newFighter(0, T);
    takeHit(f, { damage: 3, hitstunMs: 52 }, launch, 1000);
    expect(canAct(f, 1051)).toBe(false);
    expect(press(f, 'jab', 1051)).toBeNull();
    expect(tryRoll(f, 1051, T)).toBe(false);
    setGuard(f, true, 1040);
    expect(f.guardPressedAt).toBe(1040);
    expect(isGuarding(f, 1051)).toBe(false);
    expect(isGuarding(f, 1052)).toBe(true);
  });

  it('once the hitstun is over skills and rolls work even mid-flight (R2)', () => {
    const f = newFighter(0, T);
    takeHit(f, { damage: 3, hitstunMs: 52 }, launch, 1000);
    expect(f.flight).toEqual(launch);
    expect(press(f, 'jab', 1052)?.id).toBe('jab1');
    expect(tryRoll(f, 1052, T)).toBe(true);
    expect(f.flight).toEqual(launch);
  });
});
