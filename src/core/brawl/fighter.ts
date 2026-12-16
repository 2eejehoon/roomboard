// A fighter's state and what it may do (data-model.md "Fighter", FR-007~012, FR-034). Times are server ms; only values and
// times are stored, so the state survives in a socket attachment (R6).
import type { Vec3 } from '../themes.ts';
import { newCombo, type ComboState } from './combo.ts';
import type { Launch } from './flight.ts';
import { facingDir, type SkillId } from './knockback.ts';
import { isBranch, moveOf, type Button, type Dir } from './moves.ts';
import type { Tuning } from './tuning.ts';

export type Fighter = {
  damage: number;
  stamina: number;
  staminaAt: number;
  stunUntil: number;
  invulnUntil: number;
  // One for every move (006 data-model readyAt): a whiffed smash holds back a jab too. Only the chain's next hit skips it.
  readyAt: number;
  // The jab chain step (1~3) and the time of its hit (006 FR-005); null after a branch or another move.
  chain: { step: number; at: number } | null;
  crouching: boolean;
  gauge: number;
  combo: ComboState;
  holdAt: number | null;
  guarding: boolean;
  guardPressedAt: number | null;
  inputDir: [number, number] | null;
  airJumps: number;
  airRecovers: number;
  // 006 FR-007, data-model: after a launcher hit, until chaseUntil an air jump chases chaseTarget, from the ground too (R6).
  chaseUntil: number;
  chaseTarget: string | null;
  flight: Launch | null;
  // When a walk first left the arena box (FR-005): a knock-out at outsideAt + fallMaxMs unless back inside.
  outsideAt: number | null;
  knockedOutAt: number | null;
};
export type UsedSkill = { id: SkillId; step?: number; chargeMs: number };

export const newFighter = (now: number, t: Tuning): Fighter => ({
  damage: 0,
  stamina: t.stamina.max,
  staminaAt: now,
  stunUntil: 0,
  invulnUntil: 0,
  readyAt: 0,
  chain: null,
  crouching: false,
  gauge: 0,
  combo: newCombo(),
  holdAt: null,
  guarding: false,
  guardPressedAt: null,
  inputDir: null,
  airJumps: t.air.jumps,
  airRecovers: t.air.recovers,
  chaseUntil: 0,
  chaseTarget: null,
  flight: null,
  outsideAt: null,
  knockedOutAt: null,
});

export const canAct = (f: Fighter, now: number) => f.knockedOutAt === null && now >= f.stunUntil;
// A press during hitstun is kept for the wall tech (FR-019) but does not guard (FR-003).
export const isGuarding = (f: Fighter, now: number) => f.guarding && canAct(f, now);
export const staminaNow = (f: Fighter, now: number, t: Tuning) => Math.min(t.stamina.max, f.stamina + ((now - f.staminaAt) * t.stamina.perSec) / t.msPerSec);

export function setGuard(f: Fighter, on: boolean, now: number): void {
  f.guarding = on;
  if (on) f.guardPressedAt = now;
}

export function holdSmash(f: Fighter, now: number): boolean {
  if (canAct(f, now)) f.holdAt = now;
  return f.holdAt === now;
}

// 006 FR-003: crouching is the last move.a taken out of hitstun (spec Edge Cases).
export function setCrouch(f: Fighter, on: boolean, now: number): void {
  if (canAct(f, now)) f.crouching = on;
}

// The chain step that may be followed now: from the hit time + the jab cooldown, for jabChainMs (006 FR-005). 0 = none.
function chainStep(f: Fighter, now: number, t: Tuning): number {
  const from = f.chain && f.chain.at + t.skills[`jab${f.chain.step}` as SkillId].cooldownMs;
  return f.chain && from !== null && now >= from && now - from <= t.jabChainMs ? f.chain.step : 0;
}

// The move a press turns into now, or null if refused: the one readyAt, except the chain's next hit (006 FR-005·FR-026).
export function trySkill(f: Fighter, k: Button, d: Dir, airborne: boolean, now: number, t: Tuning): UsedSkill | null {
  const holdAt = f.holdAt;
  if (k === 'smash') f.holdAt = null;
  if (!canAct(f, now)) return null;
  const step = k === 'jab' && !airborne ? chainStep(f, now, t) : 0;
  const id = moveOf(k, d, airborne, step);
  // The next jab or a branch skips readyAt; a new jab1 after the 3rd or a low kick waits for it (FR-011).
  const chained = step > 0 && (id === `jab${step + 1}` || isBranch(id));
  if (!id || (!chained && now < f.readyAt)) return null;
  // Only the plain smash charges (R3: up / down + smash do not).
  if (id === 'smash') return { id, chargeMs: holdAt === null ? 0 : Math.min(now - holdAt, t.smashChargeMs) };
  const jab = /^jab(\d)$/.exec(id);
  return jab ? { id, step: Number(jab[1]), chargeMs: 0 } : { id, chargeMs: 0 };
}

// readyAt from the attacker's hitstop end (004 FR-012); a jab of the chain also keeps its hit time (FR-005). Returns readyAt.
export function commitSkill(f: Fighter, used: UsedSkill, now: number, hitstopMs: number, t: Tuning): number {
  f.readyAt = now + hitstopMs + t.skills[used.id].cooldownMs;
  f.chain = used.step ? { step: used.step, at: now } : null;
  return f.readyAt;
}

export function tryRoll(f: Fighter, now: number, t: Tuning): boolean {
  const stamina = staminaNow(f, now, t);
  if (!canAct(f, now) || stamina < t.roll.stamina) return false;
  [f.stamina, f.staminaAt, f.invulnUntil] = [stamina - t.roll.stamina, now, now + t.roll.invulnMs];
  return true;
}

export function takeHit(f: Fighter, hit: { damage: number; hitstunMs: number }, launch: Launch, now: number): void {
  // The server owns the position from here, so a walk's time outside the box (FR-005) ends too (PR #95 review).
  [f.damage, f.stunUntil, f.flight, f.holdAt, f.outsideAt] = [hit.damage, Math.max(f.stunUntil, now + hit.hitstunMs), launch, null, null];
}

const toward = (from: Vec3, to: Vec3) => [to[0] - from[0], to[2] - from[2]];

// Within reach + slack and in the front half of the attacker's facing.
export function inReach(from: Vec3, r: number, to: Vec3, reach: number, t: Tuning): boolean {
  const [dx, dz] = toward(from, to);
  const [fx, fz] = facingDir(r);
  return Math.hypot(dx, to[1] - from[1], dz) <= reach + t.reachSlack && dx * fx + dz * fz >= 0;
}

// The attacker is within half the guard arc of the defender's facing (FR-010).
export function facesFront(defender: Vec3, r: number, attacker: Vec3, t: Tuning): boolean {
  const [dx, dz] = toward(defender, attacker);
  const [fx, fz] = facingDir(r);
  const half = (t.guard.arcDeg / 2) * (Math.PI / t.degPerHalfTurn);
  return dx * fx + dz * fz >= Math.cos(half) * Math.hypot(dx, dz);
}
