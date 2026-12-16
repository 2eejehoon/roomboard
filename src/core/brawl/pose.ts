// 005 FR-013~016, research R6: which body clip a person shows now, from the events every screen already gets. A look only: it
// changes no judgement. Attacks are active on their first frame (the press is the judgement), held through the hitstop, then
// recover until readyAt; every length is the tuning table's, so retuning needs no new clip.
import type { Launch } from './flight.ts';
import type { MoveId } from './moves.ts';
import type { Tuning } from './tuning.ts';

// The clip names a character file may hold (the shipped jelly, scripts/characters/jelly.py, makes 14 of them).
export const CLIPS = [
  'Idle', 'Walk', 'Run', 'Crouch', 'Stance', 'JumpUp', 'Air', 'Land', 'AirJump', 'Recover',
  'Jab1', 'Jab2', 'Jab3', 'SmashCharge', 'Smash', 'Throw', 'Guard', 'CrouchGuard', 'Roll', 'Sidestep',
  'HurtLight', 'HurtHeavy', 'AirHurt', 'Fly', 'Bounce', 'Tech', 'KO', 'GetUp', 'Place',
  'LowKick', 'AirJab', 'Push', 'Rise', 'LowSweep', 'Launcher', 'Sweep', 'AirSmash', 'AirLauncher', 'Spike',
  'Dash', 'Quake', 'GuardPush', 'Burst',
] as const;
export type Clip = (typeof CLIPS)[number];
// windup/active/recover: t is the clip's progress, set by the tuning. once: t is a one-shot's progress. loop: t is unused.
export type Phase = 'windup' | 'active' | 'recover' | 'once' | 'loop';
export type PoseOut = { clip: Clip; phase: Phase; t: number; blendMs: number };

export type PoseInput = {
  a: 'idle' | 'walk' | 'run' | 'jump' | 'crouch';
  aAt: number; // when `a` became what it is
  arena: boolean;
  air: boolean;
  landAt?: number; // a jump of mine came down (the client sees `a` leave 'jump')
  swing?: { move: MoveId | 'burst' | 'guardPush'; at: number; hitstopMs: number; readyAt: number };
  hit?: { at: number; hitstopMs: number; stunMs: number; s: number }; // the last hit I took
  launch?: { at: number; cause: Exclude<Launch['cause'], 'block'>; s: number }; // Launch.t, .cause, .s; a `block` relaunch keeps the clip (FR-016)
  landed?: { at: number; end: 'land' | 'tech' };
  ko?: { at: number; respawnAt: number };
  stance?: { s: 'guard' | 'guard_off' | 'roll' | 'charge'; at: number };
  place?: number;
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const capital = (m: string) => (m[0].toUpperCase() + m.slice(1)) as Clip;

export function poseOf(i: PoseInput, now: number, t: Tuning): PoseOut {
  const MS = t.pose; // flyFrom: a launch at least this strong flies, a weaker one only flinches
  const hurt = (clip: Clip, phase: Phase = 'loop', p = 0): PoseOut => ({ clip, phase, t: p, blendMs: 0 }); // hits switch at once
  const own = (clip: Clip, phase: Phase = 'loop', p = 0): PoseOut => ({ clip, phase, t: p, blendMs: MS.blendMs });
  const within = (from: number, ms: number) => now >= from && now < from + ms;

  // knock-out, then standing up at the respawn
  if (i.ko && now < i.ko.respawnAt && now >= i.ko.at) return hurt('KO');
  if (i.ko && within(i.ko.respawnAt, MS.getUpMs)) return own('GetUp', 'once', (now - i.ko.respawnAt) / MS.getUpMs);

  // flying: from a launch until it lands, or until a knock-out ends it (the server sends no landed then)
  const ended = (e?: { at: number }) => !!e && i.launch && e.at >= i.launch.at && now >= e.at;
  const flying = i.launch && now >= i.launch.at && !ended(i.landed) && !ended(i.ko) ? i.launch : null;
  if (flying && ((flying.cause === 'hit' && flying.s >= MS.flyFrom) || flying.cause === 'dash')) return hurt('Fly');
  if (flying && (flying.cause === 'wall' || flying.cause === 'bounce')) return now < flying.at + MS.bounceMs ? hurt('Bounce', 'once', (now - flying.at) / MS.bounceMs) : hurt('Fly');

  // flinch for the stun (after the hitstop)
  if (i.hit && within(i.hit.at, i.hit.hitstopMs + i.hit.stunMs)) {
    const p = (now - i.hit.at) / (i.hit.hitstopMs + i.hit.stunMs);
    return hurt(i.air ? 'AirHurt' : i.hit.s >= MS.flyFrom ? 'HurtHeavy' : 'HurtLight', 'once', p);
  }
  if (i.landed?.end === 'tech' && within(i.landed.at, MS.techMs)) return own('Tech', 'once', (now - i.landed.at) / MS.techMs);

  const stance = i.stance;
  if (stance?.s === 'roll' && within(stance.at, t.roll.invulnMs)) return own('Roll', 'once', (now - stance.at) / t.roll.invulnMs);

  // attacks: a swing newer than the charge wins; a charge deepens with the time held (FR-013 강펀치)
  const swing = i.swing && now >= i.swing.at && now < i.swing.readyAt ? i.swing : null;
  if (swing && !(stance?.s === 'charge' && stance.at > swing.at)) {
    const clip = capital(swing.move);
    const end = swing.at + swing.hitstopMs;
    return now < end ? own(clip, 'active', 0) : own(clip, 'recover', (now - end) / (swing.readyAt - end));
  }
  // a charge whose release never came (a lost message) stops showing a moment after the full charge
  if (stance?.s === 'charge' && within(stance.at, t.smashChargeMs + MS.chargeLostMs) && !(i.swing && i.swing.at >= stance.at))
    return own('SmashCharge', 'windup', clamp01((now - stance.at) / t.smashChargeMs));
  if (i.place !== undefined && within(i.place, MS.placeMs)) return own('Place', 'once', (now - i.place) / MS.placeMs);

  if (stance?.s === 'guard' && now >= stance.at) return own(i.a === 'crouch' ? 'CrouchGuard' : 'Guard', 'windup', clamp01((now - stance.at) / MS.guardInMs));

  // jumps: my own air jump and recovery are launches too
  const rise = (clip: Clip, at: number) => own(clip, 'once', clamp01((now - at) / MS.airJumpMs));
  if (flying?.cause === 'air' || flying?.cause === 'chase') return rise('AirJump', flying.at);
  if (flying?.cause === 'recover') return rise('Recover', flying.at);
  if (i.a === 'jump') return now < i.aAt + MS.jumpUpMs ? own('JumpUp', 'once', (now - i.aAt) / MS.jumpUpMs) : own('Air');
  if (i.landAt !== undefined && within(i.landAt, MS.landMs)) return own('Land', 'once', (now - i.landAt) / MS.landMs);

  if (i.a === 'idle') return own(i.arena ? 'Stance' : 'Idle');
  return own(capital(i.a));
}

// A character file may hold fewer clips than CLIPS (the shipped jelly has 14). Each missing clip falls back along this table to
// the nearest one it has, so the screen still shows a punch for every move and a flinch for every hit. A look only.
const FALLBACK: Record<string, string> = {
  Jab2: 'Jab1', Jab3: 'Smash', LowKick: 'Jab1', AirJab: 'Jab1', Place: 'Jab1', Throw: 'Smash',
  Push: 'Smash', Rise: 'Smash', LowSweep: 'Smash', Launcher: 'Rise', Sweep: 'Smash', AirSmash: 'Smash', AirLauncher: 'Rise',
  Spike: 'Smash', Dash: 'Smash', Quake: 'Smash', GuardPush: 'Smash', Burst: 'Smash', Smash: 'Jab1', Jab1: 'Jab',
  SmashCharge: 'Stance', Guard: 'Stance', CrouchGuard: 'Guard', Crouch: 'Stance', Roll: 'Stance', Sidestep: 'Walk', Stance: 'Idle',
  JumpUp: 'Jump', Air: 'Jump', AirJump: 'JumpUp', Recover: 'JumpUp', Land: 'Stance',
  HurtLight: 'Hurt', HurtHeavy: 'HurtLight', AirHurt: 'HurtHeavy', Fly: 'HurtHeavy', Bounce: 'HurtHeavy', KO: 'Fly', Tech: 'Land', GetUp: 'Land',
};

// The clip to play for `clip` among the file's clip names, or null when even Idle is missing.
export function playable(clip: Clip, has: (name: string) => boolean): string | null {
  for (let c: string | undefined = clip; c; c = FALLBACK[c]) if (has(c)) return c;
  return has('Idle') ? 'Idle' : null;
}
