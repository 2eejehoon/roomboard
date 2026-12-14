// The struck body's look (005 FR-013~016 with 004 FR-020~024): which clip a fighter shows, and the hit flash, squash, spark
// and tumble, all from server values and the server clock, so every screen draws the same at the same time. A look only.
import type { PoseInput } from '../../core/brawl/pose.ts';
import { TUNING } from '../../core/brawl/tuning.ts';
import type { Pose } from '../../core/room-session.ts';
import { LOOKS } from './looks.ts';
import { FINISHERS, type FighterView } from './store.ts';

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
  kind: SparkKind; // the struck move's spark (LOOKS.hit.kinds)
  grow: number; // the spark's size by the combo so far: 1 for a first or guarded hit, more per real hit (LOOKS.comboHit.grow)
  combo: { n: number; pop: number } | null; // "N HIT" over the body: the count and 0..1 of its pop-in, null when none shows
  shock: number | null; // 0..1 progress of a floor bounce's ring, null when none shows
};
export type SparkKind = keyof typeof LOOKS.hit.kinds;
export const still: Impact = {
  flash: 0,
  squash: 0,
  spark: null,
  guarded: false,
  tumble: 0,
  kind: 'light',
  grow: 1,
  combo: null,
  shock: null,
};

const H = LOOKS.hit;

export function impactOf(f: FighterView | undefined, now: number): Impact {
  const hit = f?.hit;
  if (!hit || now < hit.at) return { ...still, tumble: tumbleOf(f, now), shock: shockOf(f, now) };
  const stopEnd = hit.at + hit.hitstopMs;
  const after = now - stopEnd;
  const kind = sparkOf(hit.move);
  const K = H.kinds[kind];
  const k = hit.guarded ? 1 - TUNING.guard.reduction : 1;
  const flash = (after < 0 ? 1 : Math.max(0, 1 - after / K.flashMs)) * k;
  const amount = Math.min(H.squashMax, H.squashBase + hit.s * H.squashPerStrength) * k;
  // Held flat through the hitstop, then a damped jelly wobble back to round.
  const squash = after < 0 ? amount : after < K.wobbleMs ? amount * Math.cos(2 * Math.PI * H.wobbleHz * (after / 1000)) * (1 - after / K.wobbleMs) : 0;
  const sparkT = (now - hit.at) / K.sparkMs;
  return {
    flash,
    squash: round(squash),
    spark: sparkT < 1 ? sparkT : null,
    guarded: hit.guarded,
    tumble: tumbleOf(f, now),
    kind,
    grow: growOf(hit),
    combo: comboOf(hit, now),
    shock: shockOf(f, now),
  };
}

// Which spark a move strikes with: launchers streak up, the spike streaks down, finishers burst, the rest are light.
export function sparkOf(move: NonNullable<FighterView['hit']>['move']): SparkKind {
  if (move === 'rise' || move === 'launcher' || move === 'airLauncher') return 'up';
  if (move === 'spike') return 'down';
  return FINISHERS.includes(move) ? 'heavy' : 'light';
}

// 006 FR-023: from the second real hit of a window, until lingerMs after that hit's stun ends. A guarded hit counts nothing.
function comboOf(hit: NonNullable<FighterView['hit']>, now: number): Impact['combo'] {
  const C = LOOKS.comboHit;
  if (hit.guarded || hit.real < C.from || now >= hit.at + hit.hitstopMs + hit.stunMs + C.lingerMs) return null;
  return { n: hit.real, pop: Math.min(1, (now - hit.at) / C.popMs) };
}

// Every real hit after the first grows the spark, so a string builds toward its finisher. A guarded hit counts nothing.
function growOf(hit: NonNullable<FighterView['hit']>): number {
  const C = LOOKS.comboHit;
  return hit.guarded ? 1 : round(Math.min(C.growMax, 1 + C.grow * (hit.real - 1)));
}

// A floor bounce (launch cause 'bounce') sends a ring along the floor from its start.
function shockOf(f: FighterView | undefined, now: number): number | null {
  const l = f?.launch;
  if (!l || l.cause !== 'bounce' || now < l.t) return null;
  const p = (now - l.t) / LOOKS.shock.durationMs;
  return p < 1 ? p : null;
}

// A strong hit's launch (one that flies, pose.flyFrom) rolls the body over once, eased out, then flies upright.
function tumbleOf(f: FighterView | undefined, now: number): number {
  const l = f?.launch;
  if (!l || l.cause !== 'hit' || l.s < TUNING.pose.flyFrom || now < l.t) return 0;
  const p = Math.min(1, (now - l.t) / H.tumbleMs);
  return -2 * Math.PI * H.turns * (1 - (1 - p) ** 2);
}

const round = (x: number) => Math.round(x * 1000) / 1000 + 0;
