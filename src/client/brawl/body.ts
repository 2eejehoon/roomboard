// The struck body's look (005 FR-013~016 with 004 FR-020~024): which clip a fighter shows, and the hit flash, squash, spark
// and tumble, all from server values and the server clock, so every screen draws the same at the same time. A look only.
import type { PoseInput } from '../../core/brawl/pose.ts';
import { TUNING } from '../../core/brawl/tuning.ts';
import type { Pose } from '../../core/room-session.ts';
import { LOOKS } from './looks.ts';
import type { FighterView } from './store.ts';

// a / aAt / landAt: the body's own move state and when it last changed (the screen keeps those, body.ts does not). In the air:
// jumping, or a launch with an upward push that has started (a launch still held by its hitstop stands where it was struck, and a
// light hit's flat push only slides the body along the ground, so it flinches standing).
export function poseInput(f: FighterView | undefined, m: { a: Pose['a']; aAt: number; landAt?: number; arena: boolean }, now: number): PoseInput {
  const l = f?.launch;
  return {
    a: m.a,
    aAt: m.aAt,
    arena: m.arena,
    air: m.a === 'jump' || (!!l && l.v[1] > 0 && now >= l.t),
    ...(m.landAt !== undefined && { landAt: m.landAt }),
    ...(f?.swing && { swing: f.swing }),
    ...(f?.hit && { hit: f.hit }),
    ...(l && l.cause !== 'block' && { launch: { at: l.t, cause: l.cause, s: l.s } }),
    ...(f?.landed && { landed: f.landed }),
    ...(f?.ko && { ko: f.ko }),
    ...(f?.stance && { stance: f.stance }),
  };
}

export type Impact = {
  flash: number; // 0..1 white over the body
  squash: number; // > 0 flattens (y × (1 − squash), x and z × (1 + squash / 2)), < 0 stretches
  spark: number | null; // 0..1 progress of the spark, null when none shows
  guarded: boolean;
  tumble: number; // radians about the body's side axis
};
export const still: Impact = {
  flash: 0,
  squash: 0,
  spark: null,
  guarded: false,
  tumble: 0,
};

const H = LOOKS.hit;

export function impactOf(f: FighterView | undefined, now: number): Impact {
  const hit = f?.hit;
  if (!hit || now < hit.at) return { ...still, tumble: tumbleOf(f, now) };
  const stopEnd = hit.at + hit.hitstopMs;
  const after = now - stopEnd;
  const k = hit.guarded ? 1 - TUNING.guard.reduction : 1;
  const flash = (after < 0 ? 1 : Math.max(0, 1 - after / H.flashMs)) * k;
  const amount = Math.min(H.squashMax, H.squashBase + hit.s * H.squashPerStrength) * k;
  // Held flat through the hitstop, then a damped jelly wobble back to round.
  const squash = after < 0 ? amount : after < H.wobbleMs ? amount * Math.cos(2 * Math.PI * H.wobbleHz * (after / 1000)) * (1 - after / H.wobbleMs) : 0;
  const sparkT = (now - hit.at) / H.sparkMs;
  return {
    flash,
    squash: round(squash),
    spark: sparkT < 1 ? sparkT : null,
    guarded: hit.guarded,
    tumble: tumbleOf(f, now),
  };
}

// A strong hit's launch (one that flies, pose.flyFrom) rolls the body over once, eased out, then flies upright.
function tumbleOf(f: FighterView | undefined, now: number): number {
  const l = f?.launch;
  if (!l || l.cause !== 'hit' || l.s < TUNING.pose.flyFrom || now < l.t) return 0;
  const p = Math.min(1, (now - l.t) / H.tumbleMs);
  return -2 * Math.PI * H.turns * (1 - (1 - p) ** 2);
}

const round = (x: number) => Math.round(x * 1000) / 1000 + 0;
