import { describe, expect, it } from 'vitest';
import { CLIPS, playable, poseOf, type PoseInput } from '../../../src/core/brawl/pose.ts';
import { TUNING } from '../../../src/core/brawl/tuning.ts';

const T = TUNING;
const FLY_FROM = T.pose.flyFrom;
const base: PoseInput = { a: 'idle', aAt: 0, arena: true, air: false };
const at = (i: Partial<PoseInput>, now: number) => poseOf({ ...base, ...i }, now, T);
const jab = (move: 'jab1' | 'jab2' | 'jab3') => ({ swing: { move, at: 1000, hitstopMs: 60, readyAt: 1300 } });

describe('poseOf (005 FR-013~016, research R6)', () => {
  it('moves: room idle, arena stance, walk and run', () => {
    expect(poseOf({ ...base, arena: false }, 0, T).clip).toBe('Idle');
    expect(at({}, 0).clip).toBe('Stance');
    expect(at({ a: 'walk' }, 0).clip).toBe('Walk');
    expect(at({ a: 'run' }, 0).clip).toBe('Run');
    expect(at({ a: 'crouch' }, 0).clip).toBe('Crouch');
  });

  it('jump: take-off 0.1 s, then the air loop; landing 0.15 s', () => {
    expect(at({ a: 'jump', aAt: 1000 }, 1050)).toMatchObject({ clip: 'JumpUp', phase: 'once', t: 0.5 });
    expect(at({ a: 'jump', aAt: 1000 }, 1200)).toMatchObject({ clip: 'Air', phase: 'loop' });
    expect(at({ landAt: 1000 }, 1075)).toMatchObject({ clip: 'Land', t: 0.5 });
    expect(at({ landAt: 1000 }, 1200).clip).toBe('Stance');
  });

  it('a jab is active from the press, held through the hitstop, then recovers until readyAt', () => {
    expect(at(jab('jab1'), 1000)).toMatchObject({ clip: 'Jab1', phase: 'active', t: 0 });
    expect(at(jab('jab1'), 1059)).toMatchObject({ clip: 'Jab1', phase: 'active', t: 0 });
    expect(at(jab('jab1'), 1060 + 120)).toMatchObject({ clip: 'Jab1', phase: 'recover', t: 0.5 });
    expect(at(jab('jab1'), 1300).clip).toBe('Stance');
    expect([at(jab('jab2'), 1000).clip, at(jab('jab3'), 1000).clip]).toEqual(['Jab2', 'Jab3']);
  });

  it('every move id has its clip', () => {
    for (const move of [...Object.keys(T.skills), 'burst', 'guardPush']) {
      expect(CLIPS, move).toContain(at({ swing: { move: move as never, at: 0, hitstopMs: 0, readyAt: 100 } }, 0).clip);
    }
  });

  it('a smash charge deepens with the time held, and the release is the smash', () => {
    const charge = { stance: { s: 'charge' as const, at: 1000 } };
    expect(at(charge, 1000 + T.smashChargeMs / 2)).toMatchObject({ clip: 'SmashCharge', phase: 'windup', t: 0.5 });
    expect(at(charge, 1000 + T.smashChargeMs * 1.5)).toMatchObject({ clip: 'SmashCharge', t: 1 });
    expect(at({ ...charge, swing: { move: 'smash', at: 1400, hitstopMs: 80, readyAt: 2000 } }, 1400)).toMatchObject({ clip: 'Smash', phase: 'active' });
  });

  it('guard after 0.08 s holds; crouched it is the low guard; off is off', () => {
    expect(at({ stance: { s: 'guard', at: 1000 } }, 1040)).toMatchObject({ clip: 'Guard', phase: 'windup', t: 0.5 });
    expect(at({ stance: { s: 'guard', at: 1000 } }, 5000)).toMatchObject({ clip: 'Guard', t: 1 });
    expect(at({ a: 'crouch', stance: { s: 'guard', at: 1000 } }, 5000).clip).toBe('CrouchGuard');
    expect(at({ stance: { s: 'guard_off', at: 1000 } }, 5000).clip).toBe('Stance');
  });

  it('a roll lasts its invulnerable time', () => {
    expect(at({ stance: { s: 'roll', at: 1000 } }, 1000 + T.roll.invulnMs / 2)).toMatchObject({ clip: 'Roll', t: 0.5 });
    expect(at({ stance: { s: 'roll', at: 1000 } }, 1000 + T.roll.invulnMs).clip).toBe('Stance');
  });

  it('a hit: flinch (light or heavy) for the stun, in the air the air flinch; a strong launch flies', () => {
    // as the server sends them: the launch starts after the hitstop and carries the strength
    const hit = (s: number) => ({ hit: { at: 1000, hitstopMs: 50, stunMs: 200, s }, launch: { at: 1050, cause: 'hit' as const, s } });
    expect(at(hit(5), 1100)).toMatchObject({ clip: 'HurtLight', blendMs: 0 });
    expect(at(hit(FLY_FROM - 1), 1100).clip).toBe('HurtLight');
    expect(at({ ...hit(5), air: true }, 1100).clip).toBe('AirHurt');
    expect(at(hit(5), 1250).clip).toBe('Stance');
    expect(at(hit(FLY_FROM), 1020).clip).toBe('HurtHeavy'); // the hitstop, before the launch
    expect(at(hit(FLY_FROM), 1100)).toMatchObject({ clip: 'Fly', phase: 'loop', blendMs: 0 });
    expect(at({ ...hit(FLY_FROM), landed: { at: 1500, end: 'land' } }, 1600).clip).toBe('Stance');
    expect(at({ ...hit(5), launch: { at: 1050, cause: 'hit', s: 5 } }, 1300).clip).toBe('Stance'); // a weak push only flinches
  });

  it('launch causes (FR-016): wall and floor bounce 0.1 s then fly, air jump, recovery, a dash fall flies', () => {
    const launch = (cause: 'wall' | 'bounce' | 'air' | 'chase' | 'recover' | 'dash') => ({ launch: { at: 1000, cause, s: 10 } });
    expect(at(launch('wall'), 1050)).toMatchObject({ clip: 'Bounce', blendMs: 0 });
    expect(at(launch('bounce'), 1150).clip).toBe('Fly');
    expect(at(launch('air'), 1050).clip).toBe('AirJump');
    expect(at(launch('chase'), 1050).clip).toBe('AirJump');
    expect(at(launch('recover'), 1000 + T.pose.airJumpMs / 2)).toMatchObject({ clip: 'Recover', phase: 'once', t: 0.5 });
    expect(at(launch('dash'), 1050).clip).toBe('Fly');
  });

  it('landing with a tech shows the tech', () => {
    expect(at({ launch: { at: 900, cause: 'hit', s: 50 }, hit: { at: 860, hitstopMs: 40, stunMs: 0, s: 50 }, landed: { at: 1000, end: 'tech' } }, 1100).clip).toBe('Tech');
  });

  it('knock-out falls until the respawn, then stands up for 0.4 s', () => {
    const ko = { ko: { at: 1000, respawnAt: 4000 } };
    expect(at(ko, 2000)).toMatchObject({ clip: 'KO', blendMs: 0 });
    expect(at(ko, 4200)).toMatchObject({ clip: 'GetUp', t: 0.5 });
    expect(at(ko, 4400).clip).toBe('Stance');
  });

  it('a flight that ends in a knock-out ends there (no landed comes): standing after the respawn (PR #130 review)', () => {
    const fell = { launch: { at: 540, cause: 'hit' as const, s: 50 }, hit: { at: 500, hitstopMs: 40, stunMs: 0, s: 50 }, ko: { at: 1000, respawnAt: 4000 } };
    expect(at(fell, 800).clip).toBe('Fly');
    expect(at(fell, 4000 + T.pose.getUpMs).clip).toBe('Stance');
    expect(at({ ...fell, launch: { at: 540, cause: 'recover', s: 10 } }, 5000).clip).toBe('Stance');
  });

  it('priority (FR-015): knock-out > flying > flinch > tech > roll > attack > guard > jump > move', () => {
    const all: Partial<PoseInput> = {
      a: 'jump',
      aAt: 990,
      stance: { s: 'guard', at: 990 },
      swing: { move: 'jab1', at: 995, hitstopMs: 60, readyAt: 1300 },
      hit: { at: 1000, hitstopMs: 50, stunMs: 300, s: FLY_FROM },
      launch: { at: 1050, cause: 'hit', s: FLY_FROM },
      ko: { at: 1000, respawnAt: 4000 },
    };
    const order = ['KO', 'Fly', 'HurtHeavy', 'Jab1', 'Guard', 'JumpUp'];
    const strip: (keyof PoseInput)[] = ['ko', 'launch', 'hit', 'swing', 'stance', 'a'];
    let i = { ...all };
    order.forEach((clip, k) => {
      expect(at(i, 1050).clip, `step ${k}`).toBe(clip);
      i = { ...i, [strip[k]]: strip[k] === 'a' ? 'idle' : undefined };
    });
    expect(at({ stance: { s: 'roll', at: 1000 }, swing: { move: 'jab1', at: 1000, hitstopMs: 60, readyAt: 1300 } }, 1050).clip).toBe('Roll');
    expect(at({ landed: { at: 1000, end: 'tech' }, stance: { s: 'roll', at: 1000 } }, 1050).clip).toBe('Tech');
  });

  it('tuning sets the lengths: a longer roll lasts longer', () => {
    const slow = { ...T, roll: { ...T.roll, invulnMs: 600 } };
    expect(poseOf({ ...base, stance: { s: 'roll', at: 0 } }, 450, slow).clip).toBe('Roll');
  });

  it('a file with fewer clips plays the nearest one it has (the jelly body has 14, the old one 7)', () => {
    const jelly = new Set(['Idle', 'Walk', 'Run', 'Jump', 'JumpUp', 'Air', 'Land', 'Stance', 'Jab1', 'SmashCharge', 'Smash', 'HurtLight', 'HurtHeavy', 'Fly']);
    const old = new Set(['Idle', 'Walk', 'Run', 'Jump', 'Stance', 'Jab', 'Hurt']);
    const j = (c: (typeof CLIPS)[number]) => playable(c, (n) => jelly.has(n));
    const o = (c: (typeof CLIPS)[number]) => playable(c, (n) => old.has(n));
    for (const clip of CLIPS) {
      expect(jelly.has(j(clip)!), clip).toBe(true);
      expect(old.has(o(clip)!), clip).toBe(true);
    }
    expect([j('Jab1'), j('Jab2'), j('Jab3'), j('Launcher'), j('AirHurt'), j('KO'), j('Guard')]).toEqual(['Jab1', 'Jab1', 'Smash', 'Smash', 'HurtHeavy', 'Fly', 'Stance']);
    // attacks stay attacks and hits stay hits in the old file too
    expect([o('Jab2'), o('Spike'), o('HurtHeavy'), o('Fly')]).toEqual(['Jab', 'Jab', 'Hurt', 'Hurt']);
    expect(playable('Fly', () => false)).toBeNull();
  });
});
