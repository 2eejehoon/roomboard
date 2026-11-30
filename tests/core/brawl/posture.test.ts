// T006 (006 FR-013·014, R4): posture × height (table P) and the line / wide / around areas.
import { describe, expect, it } from 'vitest';
import { newFighter, setCrouch, setGuard, takeHit } from '../../../src/core/brawl/fighter.ts';
import { inArea, postureOf, postureResult } from '../../../src/core/brawl/posture.ts';
import { TUNING as t } from '../../../src/core/brawl/tuning.ts';
import type { Vec3 } from '../../../src/core/themes.ts';

// tasks.md 표 P.
const P = {
  stand: { high: 'hit', mid: 'hit', low: 'hit', grab: 'hit' },
  guard: { high: 'block', mid: 'block', low: 'hit', grab: 'hit' },
  crouch: { high: 'miss', mid: 'hit', low: 'hit', grab: 'miss' },
  crouchGuard: { high: 'miss', mid: 'hit', low: 'block', grab: 'miss' },
} as const;

describe('postureResult (table P)', () => {
  it.each(Object.entries(P).flatMap(([posture, row]) => Object.entries(row).map(([height, r]) => [posture, height, r])))('%s × %s → %s', (posture, height, r) => {
    expect(postureResult(height as keyof (typeof P)['stand'], posture as keyof typeof P)).toBe(r);
  });
});

describe('postureOf', () => {
  const f = () => newFighter(0, t);

  it('guard and crouch make the four postures; guard counts only from the front', () => {
    const a = f();
    expect(postureOf(a, 100, true, false)).toBe('stand');
    setGuard(a, true, 100);
    expect(postureOf(a, 100, true, false)).toBe('guard');
    // From outside the front a guard is no guard: "막음" becomes "맞음".
    expect(postureOf(a, 100, false, false)).toBe('stand');
    setCrouch(a, true, 100);
    expect(postureOf(a, 100, true, false)).toBe('crouchGuard');
    expect(postureOf(a, 100, false, false)).toBe('crouch');
    setGuard(a, false, 100);
    expect(postureOf(a, 100, true, false)).toBe('crouch');
  });

  it('someone in the air stands', () => {
    const a = f();
    setCrouch(a, true, 0);
    setGuard(a, true, 0);
    expect(postureOf(a, 100, true, true)).toBe('stand');
  });

  it('a crouch sent during hitstun does not change the posture (spec Edge Cases)', () => {
    const a = f();
    takeHit(a, { damage: 3, hitstunMs: 300 }, { t: 0, p: [0, 1, 0], v: [0, 0, 0], s: 1, cause: 'hit' }, 0);
    setCrouch(a, true, 100);
    expect(a.crouching).toBe(false);
    setCrouch(a, true, 300);
    expect(a.crouching).toBe(true);
    takeHit(a, { damage: 3, hitstunMs: 300 }, { t: 400, p: [0, 1, 0], v: [0, 0, 0], s: 1, cause: 'hit' }, 400);
    setCrouch(a, false, 500);
    expect(a.crouching).toBe(true);
  });
});

describe('inArea (FR-014, R4)', () => {
  // The attacker at the origin faces +z (r = 0), so the sideways offset is x.
  const from: Vec3 = [0, 1, 0];
  const at = (x: number, z: number): Vec3 => [x, 1, z];

  it('line: within reach and at most lineHalfWidth off the facing line', () => {
    expect(inArea('line', from, 0, at(0.5, 1), 1.2, true, t)).toBe(true);
    expect(inArea('line', from, 0, at(0.51, 1), 1.2, true, t)).toBe(false);
    // One sidestep (1 cell) out of the line.
    expect(inArea('line', from, 0, at(t.sidestep.distance, 1), 1.2, true, t)).toBe(false);
    expect(inArea('line', from, 0, at(0, 1.5), 1.2, true, t)).toBe(true);
    expect(inArea('line', from, 0, at(0, 1.51), 1.2, true, t)).toBe(false);
    expect(inArea('line', from, 0, at(0, -0.5), 1.2, true, t)).toBe(false);
  });

  it('wide: the front half, 90° to each side, not behind', () => {
    expect(inArea('wide', from, 0, at(1.2, 0), 1.4, true, t)).toBe(true);
    expect(inArea('wide', from, 0, at(-1.2, 0), 1.4, true, t)).toBe(true);
    expect(inArea('wide', from, 0, at(0.8, 0.8), 1.4, true, t)).toBe(true);
    expect(inArea('wide', from, 0, at(0, -0.5), 1.4, true, t)).toBe(false);
  });

  it('around: behind too, but only someone on the ground', () => {
    expect(inArea('around', from, 0, at(0, -2), 2, true, t)).toBe(true);
    expect(inArea('around', from, 0, at(1.5, 1.5), 2, true, t)).toBe(true);
    expect(inArea('around', from, 0, at(0, -2), 2, false, t)).toBe(false);
    expect(inArea('around', from, 0, at(0, -2.4), 2, true, t)).toBe(false);
  });
});
