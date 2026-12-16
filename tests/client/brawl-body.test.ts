// 005 T012·T013 with 004 FR-020~024: the store keeps each fighter's last pose events, and the struck body's looks (flash, squash,
// spark, tumble) come from those server values at the server time, so every screen draws them alike.
import { describe, expect, it } from 'vitest';
import { impactOf, poseInput } from '../../src/client/brawl/body.ts';
import { LOOKS } from '../../src/client/brawl/looks.ts';
import { applyBrawl, initialBrawl, type BrawlState, type FighterView } from '../../src/client/brawl/store.ts';
import type { Launch } from '../../src/core/brawl/flight.ts';
import { poseOf } from '../../src/core/brawl/pose.ts';
import { TUNING } from '../../src/core/brawl/tuning.ts';
import type { ServerMessage } from '../../src/core/protocol.ts';

const H = LOOKS.hit;
const launch = (s: number, t = 1060): Launch => ({
  t,
  p: [30, 1, 4],
  v: [2, 4, 0],
  s,
  cause: 'hit',
});
const swing = (s: number, guarded = false): ServerMessage => ({
  t: 'swing',
  peerId: 'a',
  k: 'smash',
  move: 'smash',
  at: 1000,
  hitstopMs: 60,
  readyAt: 1900,
  gauge: 0,
  hits: [
    {
      peerId: 'b',
      damage: 30,
      guarded,
      hitstopMs: 60,
      height: 'mid',
      stunMs: 300,
      real: 1,
      gauge: 0,
      launch: launch(s),
    },
  ],
});
const apply = (msgs: ServerMessage[]) => msgs.reduce<BrawlState>((s, m) => applyBrawl(s, m, 'at' in m ? m.at : 0, () => undefined, 'a'), initialBrawl);

describe('brawl store: pose events (005 T012)', () => {
  it('a swing keeps the attacker swing and the target hit; stance, landed and knock-out are kept too', () => {
    let s = apply([swing(25), { t: 'stance', peerId: 'a', s: 'guard', at: 2000 }, { t: 'landed', peerId: 'b', p: [33, 1, 4], end: 'tech', at: 2100 }]);
    expect(s.fighters.a).toMatchObject({
      swing: { move: 'smash', at: 1000, hitstopMs: 60, readyAt: 1900 },
      stance: { s: 'guard', at: 2000 },
    });
    expect(s.fighters.b).toMatchObject({
      hit: { at: 1000, hitstopMs: 60, stunMs: 300, s: 25, guarded: false, real: 1, move: 'smash' },
      landed: { at: 2100, end: 'tech' },
      launch: null,
    });
    s = applyBrawl(
      s,
      {
        t: 'knocked_out',
        peerId: 'b',
        respawnAt: 5000,
        stocks: null,
        out: false,
        at: 2500,
      },
      2500,
      () => undefined,
      'a',
    );
    expect(s.fighters.b.ko).toEqual({ at: 2500, respawnAt: 5000 });
    s = applyBrawl(s, { t: 'respawned', peerId: 'b', p: [30, 1, 4], at: 5000 }, 5000, () => undefined, 'a');
    // a respawn keeps only the knock-out, for the stand-up
    expect(s.fighters.b).toMatchObject({ ko: { at: 2500 }, damage: 0 });
    expect([s.fighters.b.hit, s.fighters.b.landed]).toEqual([undefined, undefined]);
  });

  it('a whiff keeps the swing without holding the attacker (no hitstop without a hit)', () => {
    const s = apply([{ ...swing(25), hits: [] } as ServerMessage]);
    expect(s.fighters.a).toMatchObject({
      swing: { move: 'smash' },
      stopUntil: 0,
    });
  });

  it('poseInput turns them into poseOf input: the attacker smashes, the target flies after the hitstop', () => {
    const s = apply([swing(25)]);
    const pose = (id: string, now: number) => poseOf(poseInput(s.fighters[id], { a: 'idle', aAt: 0, arena: true }, now), now, TUNING).clip;
    expect([pose('a', 1000), pose('b', 1000), pose('b', 1100)]).toEqual(['Smash', 'HurtHeavy', 'Fly']);
  });

  it('a light hit that only slides the target along the ground flinches it standing, not in the air', () => {
    const flat = swing(5) as Extract<ServerMessage, { t: 'swing' }>;
    const s = apply([{ ...flat, hits: [{ ...flat.hits[0], launch: { ...launch(5), v: [0.8, 0, 0] } }] }]);
    const pose = (now: number) => poseOf(poseInput(s.fighters.b, { a: 'idle', aAt: 0, arena: true }, now), now, TUNING).clip;
    expect([pose(1030), pose(1100)]).toEqual(['HurtLight', 'HurtLight']);
  });
});

describe('the struck body (impactOf)', () => {
  const f = (s: number, guarded = false) => apply([swing(s, guarded)]).fighters.b as FighterView;

  // The fixture's smash strikes heavy (sparkOf), so its flash, wobble and spark run the heavy kind's times.
  const K = H.kinds.heavy;

  it('white through the hitstop, then fading over flashMs', () => {
    expect(impactOf(f(10), 999).flash).toBe(0);
    expect(impactOf(f(10), 1030).flash).toBe(1);
    expect(impactOf(f(10), 1060 + K.flashMs / 2).flash).toBeCloseTo(0.5);
    expect(impactOf(f(10), 1060 + K.flashMs).flash).toBe(0);
  });

  it('squashed by strength (capped) through the hitstop, wobbling back to round after wobbleMs', () => {
    const weak = impactOf(f(5), 1030).squash;
    const strong = impactOf(f(25), 1030).squash;
    expect(strong).toBeGreaterThan(weak);
    expect(impactOf(f(999), 1030).squash).toBe(H.squashMax);
    const after = [0, 40, 80, 120].map((ms) => impactOf(f(25), 1060 + ms).squash);
    expect(
      after.some((x) => x < 0),
      'it overshoots into a stretch',
    ).toBe(true);
    expect(impactOf(f(25), 1060 + K.wobbleMs).squash).toBe(0);
  });

  it('a guarded hit flashes and squashes less, and its spark is the guard colour', () => {
    expect(impactOf(f(25, true), 1030).flash).toBeLessThan(1);
    expect(impactOf(f(25, true), 1030).squash).toBeLessThan(impactOf(f(25), 1030).squash);
    expect(impactOf(f(25, true), 1030).guarded).toBe(true);
  });

  it('a spark from the hit for sparkMs', () => {
    expect(impactOf(f(10), 1000).spark).toBe(0);
    expect(impactOf(f(10), 1000 + K.sparkMs / 2).spark).toBeCloseTo(0.5);
    expect(impactOf(f(10), 1000 + K.sparkMs).spark).toBeNull();
  });

  it('only a launch that flies tumbles: one turn over tumbleMs from launch.t, none while held', () => {
    expect(impactOf(f(TUNING.pose.flyFrom - 1), 1200).tumble).toBe(0);
    expect(impactOf(f(25), 1050).tumble).toBe(0);
    expect(impactOf(f(25), 1060 + H.tumbleMs / 2).tumble).toBeLessThan(0);
    expect(impactOf(f(25), 1060 + H.tumbleMs).tumble).toBeCloseTo(-2 * Math.PI * H.turns);
    expect(impactOf(undefined, 1000)).toEqual({
      flash: 0,
      squash: 0,
      spark: null,
      guarded: false,
      tumble: 0,
      kind: 'light',
      grow: 1,
      combo: null,
      shock: null,
    });
  });

  it('is the same on every screen: a function of server values and server time only', () => {
    expect(impactOf(f(25), 1100)).toEqual(impactOf(apply([swing(25)]).fighters.b, 1100));
  });
});

// "좀 더 특별한 손맛과 콤보": each move strikes with its own spark, a string shows "N HIT", and a floor bounce rings.
describe('hit looks per move, the combo counter and the floor bounce', () => {
  const hitBy = (move: string, real: number, guarded = false): ServerMessage => {
    const m = swing(25, guarded) as Extract<ServerMessage, { t: 'swing' }>;
    return { ...m, move: move as typeof m.move, hits: m.hits.map((h) => ({ ...h, real })) };
  };

  it('a jab strikes light, a finisher heavy, a launcher up and the spike down', () => {
    const kind = (move: string) => impactOf(apply([hitBy(move, 1)]).fighters.b, 1010).kind;
    expect(['jab1', 'jab2', 'airJab', 'jab3', 'smash', 'rise', 'airLauncher', 'spike'].map(kind)).toEqual(['light', 'light', 'light', 'heavy', 'heavy', 'up', 'up', 'down']);
  });

  it('shows "N HIT" from the second real hit until lingerMs after the stun, never on a guard', () => {
    const C = LOOKS.comboHit;
    expect(impactOf(apply([hitBy('jab1', 1)]).fighters.b, 1010).combo).toBeNull();
    const b = apply([hitBy('jab2', 2)]).fighters.b;
    expect(impactOf(b, 1000).combo).toEqual({ n: 2, pop: 0 });
    expect(impactOf(b, 1000 + C.popMs).combo).toEqual({ n: 2, pop: 1 });
    expect(impactOf(b, 1000 + 60 + 300 + C.lingerMs - 1).combo).toMatchObject({ n: 2 });
    expect(impactOf(b, 1000 + 60 + 300 + C.lingerMs).combo).toBeNull();
    expect(impactOf(apply([hitBy('jab2', 2, true)]).fighters.b, 1010).combo).toBeNull();
  });

  // "단순 타격은 빠르고 짧게 큰기술을 위한 콤보 느낌으로": a jab flashes and sparks for a moment, a finisher holds.
  it('a light hit flashes, wobbles and sparks shorter than a finisher', () => {
    const { light, heavy } = H.kinds;
    expect([light.flashMs, light.wobbleMs, light.sparkMs]).toEqual([60, 220, 150]);
    for (const k of ['flashMs', 'wobbleMs', 'sparkMs'] as const) expect(light[k], k).toBeLessThan(heavy[k]);
    const jab = apply([hitBy('jab1', 1)]).fighters.b;
    expect(impactOf(jab, 1000 + light.sparkMs - 1).spark).not.toBeNull();
    expect(impactOf(jab, 1000 + light.sparkMs).spark).toBeNull();
    expect(impactOf(apply([hitBy('jab3', 1)]).fighters.b, 1000 + light.sparkMs).spark).not.toBeNull();
  });

  it('the spark grows by grow per real hit up to growMax, never on a guard', () => {
    const grow = (real: number, guarded = false) => impactOf(apply([hitBy('jab2', real, guarded)]).fighters.b, 1010).grow;
    expect([1, 2, 3, 4, 8].map((n) => grow(n))).toEqual([1, 1.12, 1.24, 1.36, 1.7]);
    expect(grow(20)).toBe(LOOKS.comboHit.growMax);
    expect(grow(4, true)).toBe(1);
  });

  it('a floor bounce rings for durationMs from its launch', () => {
    const bounce: ServerMessage = { t: 'launch', peerId: 'b', at: 2000, launch: { t: 2000, p: [30, 1, 4], v: [1, 3, 0], s: 10, cause: 'bounce' } };
    const b = apply([hitBy('spike', 3), bounce]).fighters.b;
    expect(impactOf(b, 1999).shock).toBeNull();
    expect(impactOf(b, 2000 + LOOKS.shock.durationMs / 2).shock).toBeCloseTo(0.5);
    expect(impactOf(b, 2000 + LOOKS.shock.durationMs).shock).toBeNull();
    expect(impactOf(apply([hitBy('smash', 1)]).fighters.b, 1100).shock).toBeNull();
  });
});
