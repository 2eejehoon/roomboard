// What a hit does to a posture (006 FR-013, table P) and who an attack's area reaches (FR-014, FR-019, R4).
import type { Vec3 } from '../themes.ts';
import { inReach, isGuarding, type Fighter } from './fighter.ts';
import { facingDir } from './knockback.ts';
import type { Tuning } from './tuning.ts';

export type Height = 'high' | 'mid' | 'low' | 'grab';
export type Area = 'line' | 'wide' | 'around';
export type Posture = 'stand' | 'guard' | 'crouch' | 'crouchGuard';
export type HitOutcome = 'hit' | 'block' | 'miss';

const TABLE: Record<Posture, Record<Height, HitOutcome>> = {
  stand: { high: 'hit', mid: 'hit', low: 'hit', grab: 'hit' },
  guard: { high: 'block', mid: 'block', low: 'hit', grab: 'hit' },
  crouch: { high: 'miss', mid: 'hit', low: 'hit', grab: 'miss' },
  crouchGuard: { high: 'miss', mid: 'hit', low: 'block', grab: 'miss' },
};

export const postureResult = (height: Height, posture: Posture): HitOutcome => TABLE[posture][height];

// front: the attacker is in the defender's guard arc (facesFront). Someone in the air stands (FR-013).
export function postureOf(f: Fighter, now: number, front: boolean, airborne: boolean): Posture {
  if (airborne) return 'stand';
  const guard = front && isGuarding(f, now);
  return f.crouching ? (guard ? 'crouchGuard' : 'crouch') : guard ? 'guard' : 'stand';
}

// line: inReach and at most lineHalfWidth off the facing line. wide: inReach (the front half). around: distance only, on the ground only.
export function inArea(area: Area, from: Vec3, r: number, to: Vec3, reach: number, grounded: boolean, t: Tuning): boolean {
  if (area === 'around') return grounded && Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) <= reach + t.reachSlack;
  if (!inReach(from, r, to, reach, t)) return false;
  const [fx, fz] = facingDir(r);
  return area === 'wide' || Math.abs((to[0] - from[0]) * fz - (to[2] - from[2]) * fx) <= t.area.lineHalfWidth;
}
