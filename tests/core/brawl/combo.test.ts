// T010 (006 FR-010·011·012·021·023, SC-003·SC-004): tasks.md 표 C and property test S. Times in ms, the first hit at 0.
// Only the pure combo functions are called; data-model "ComboState" 1~5 is the rule.
import { describe, expect, it } from 'vitest';
import { canBurst, comboBounce, comboHit, cutStun, newCombo, type ComboHit, type ComboState } from '../../../src/core/brawl/combo.ts';
import { resolveHit } from '../../../src/core/brawl/knockback.ts';
import { TUNING as t } from '../../../src/core/brawl/tuning.ts';

const c = t.combo;
const stun = (n: number) => Math.round(c.stunMaxMs * c.decay ** (n - 1));
// A jab (a combo move) at 0%: hitstop 35. A lone smash at 0% without a cancel: s 20.4, hitstop 112, 004 hitstun 300.
const jab: ComboHit = { guarded: false, combo: true, hitstopMs: 35, stunMs: 52 };
const smash: ComboHit = { guarded: false, combo: false, hitstopMs: 112, stunMs: 300 };
const blocked = (() => {
  const r = resolveHit({ before: 0, skill: 'jab1', chargeMs: 0, guarded: true }, t);
  return { guarded: true, combo: true, hitstopMs: r.hitstopMs, stunMs: r.hitstunMs } satisfies ComboHit;
})();

type Step = { n: number; real: number; stunMs: number; invulnUntil: number | null; g?: number; relaunch: boolean };
// Applies hits [time, hit] in order to one fighter's state.
function play(hits: [number, ComboHit][], from: ComboState = newCombo()) {
  let s = from;
  const steps: Step[] = [];
  for (const [now, hit] of hits) {
    const r = comboHit(s, hit, now, t);
    s = r.c;
    steps.push({ n: s.n, real: s.real, stunMs: r.stunMs, invulnUntil: r.invulnUntil, g: r.g, relaunch: r.relaunch });
  }
  return { s, steps };
}
const every = (ms: number, count: number, hit = jab, start = 0): [number, ComboHit][] => Array.from({ length: count }, (_, i) => [start + i * ms, hit]);

describe('table C', () => {
  it('the decay column and the cap', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(stun)).toEqual([600, 540, 486, 437, 394, 354, 319]);
  });

  it('C1: 8 jabs, each inside the last one\'s hitstun (300 apart, under the 7th hit\'s 319): N and real 1~8, the 8th stuns only its hitstop', () => {
    const { steps } = play(every(300, 8));
    expect(steps.map((x) => [x.n, x.real])).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, n]));
    expect(steps.map((x) => x.stunMs)).toEqual([600, 540, 486, 437, 394, 354, 319, jab.hitstopMs]);
  });

  it('C2: after the cap the window closes at T + h and nothing lands until T + h + 500; then N 6 → 7 → 8 (cap again) in 3 hits', () => {
    const { s, steps } = play(every(300, 8));
    const [T, h] = [2100, jab.hitstopMs];
    expect(s).toMatchObject({ until: T + h, closedAt: T + h + c.breakInvulnMs, capped: true });
    const invul = steps[7].invulnUntil!;
    expect(invul).toBe(T + h + 500);
    // The server skips anyone with now < invulnUntil, so T + h + 499 does not land.
    expect(T + h + 499).toBeLessThan(invul);
    const again = play(every(300, 3, jab, invul), s).steps;
    expect(again.map((x) => [x.n, x.real, x.stunMs])).toEqual([
      [6, 1, 354],
      [7, 2, 319],
      [8, 3, jab.hitstopMs],
    ]);
    expect(again[2].invulnUntil).toBe(invul + 600 + h + 500);
  });

  const seven = () => play(every(300, 7)).s;
  it('C3: stop at 7 hits (closed at t7 + 319), a jab at close + 999 is the cap with real 1 (no "N HIT")', () => {
    const s = seven();
    const close = 1800 + 319;
    expect(s.closedAt).toBe(close);
    const { steps } = play([[close + 999, jab]], s);
    expect(steps[0]).toMatchObject({ n: 8, real: 1, stunMs: jab.hitstopMs });
  });

  it('C4: the same at close + 1000 is N 1 (the protection is "less than")', () => {
    expect(play([[1800 + 319 + 1000, jab]], seven()).steps[0]).toMatchObject({ n: 1, real: 1, stunMs: 600 });
  });

  it('C5: a jab exactly when the last hitstun ends opens a new window that counts on, up to the cap', () => {
    let at = 0;
    let s = newCombo();
    const ns: [number, number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const r = comboHit(s, jab, at, t);
      s = r.c;
      ns.push([s.n, s.real, r.stunMs]);
      at += r.stunMs;
    }
    expect(ns).toEqual([
      [1, 1, 600],
      [2, 1, 540],
      [3, 1, 486],
      [4, 1, 437],
      [5, 1, 394],
      [6, 1, 354],
      [7, 1, 319],
      [8, 1, jab.hitstopMs],
    ]);
    expect(s.capped).toBe(true);
  });

  it('C6: a jab at 599 is inside the window: N 2, real 2', () => {
    expect(play([[0, jab], [599, jab]]).steps[1]).toMatchObject({ n: 2, real: 2, stunMs: 540 });
  });

  it('C7: a lone smash outside the protection is 004 as it was: N 1, hitstun 300', () => {
    expect(play([[0, smash]]).steps[0]).toMatchObject({ n: 1, real: 1, stunMs: 300 });
  });

  it('C8: jab (closed at 600), a lone smash at 1000 is protected: N 2, hitstun round(300 × 0.9) = 270', () => {
    expect(play([[0, jab], [1000, smash]]).steps[1]).toMatchObject({ n: 2, real: 1, stunMs: 270 });
  });

  it('C9: a blocked jab (0%: s 0.212, hitstun 31) leaves the combo state alone', () => {
    expect(blocked.stunMs).toBe(31);
    const before = play([[0, jab]]).s;
    const r = comboHit(before, blocked, 100, t);
    expect(r.c).toEqual(before);
    expect(r.stunMs).toBe(31);
    expect(comboHit(newCombo(), blocked, 0, t).c).toEqual(newCombo());
  });

  it('C10: a low kick during the blocked hitstun is not inside a window: a new one, N 1, 600', () => {
    const { steps } = play([[0, blocked], [10, jab]]);
    expect(steps[1]).toMatchObject({ n: 1, real: 1, stunMs: 600 });
  });

  it('C11: jab (closed 600), blocked at 800, jab at 1500: the block did not move closedAt, so N 2, real 1', () => {
    expect(play([[0, jab], [800, blocked], [1500, jab]]).steps[2]).toMatchObject({ n: 2, real: 1 });
  });

  it('C12: two attackers alternate jabs 175 apart up to N 7 at 1050: held 1369, then N 8 for 1000 ms, N 1 after', () => {
    const { s, steps } = play(every(175, 7));
    expect(steps.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.until).toBe(1050 + 319);
    expect(play([[1369, jab]], s).steps[0].n).toBe(8);
    expect(play([[1369 + 999, jab]], s).steps[0].n).toBe(8);
    expect(play([[1369 + 1000, jab]], s).steps[0].n).toBe(1);
  });

  it('C13: two jabs in the same ms, applied in arrival order: N 1, then inside the window N 2 real 2', () => {
    expect(play([[0, jab], [0, jab]]).steps.map((x) => [x.n, x.real])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it('C14: a wide hit on three people counts each one\'s own N', () => {
    const two = play([[0, jab], [300, jab]]).s;
    const sweep: ComboHit = { ...smash, combo: true };
    expect([two, newCombo(), newCombo()].map((s) => comboHit(s, sweep, 500, t).c.n)).toEqual([3, 1, 1]);
  });

  it('C15: a burst at real 2 in a window with 50 stamina ends the window there; a hit within 999 counts on', () => {
    const { s } = play([[0, jab], [300, jab]]);
    expect(canBurst(s, 400, t.burst.stamina, t)).toBe(true);
    const cut = cutStun(s, 400);
    expect(cut).toMatchObject({ until: 400, closedAt: 400 });
    expect(play([[400 + 999, jab]], cut).steps[0]).toMatchObject({ n: 3, real: 1 });
    expect(play([[400 + 1000, jab]], cut).steps[0]).toMatchObject({ n: 1 });
  });

  it('C16: no burst at real 1 (even at N 6 by the protection), at 49 stamina, or out of hitstun', () => {
    const protectedSix = play([[0, jab]], { ...newCombo(), n: 5, closedAt: -1 }).s;
    expect(protectedSix).toMatchObject({ n: 6, real: 1 });
    expect(canBurst(protectedSix, 100, 100, t)).toBe(false);
    const { s } = play([[0, jab], [300, jab]]);
    expect(canBurst(s, 400, t.burst.stamina - 1, t)).toBe(false);
    expect(canBurst(s, s.until, 100, t)).toBe(false);
  });

  it('C17: a push (burst, guard cancel) neither opens nor extends a window; hitstun is 004: strength 6 → 240, 8 → 300', () => {
    const before = play([[0, jab]]).s;
    const stun004 = (s: number) => Math.min(t.hitstunMaxMs, s * t.hitstunMsPerStrength);
    expect([stun004(t.burst.strength), stun004(t.guardCancel.strength)]).toEqual([240, 300]);
    const r = comboHit(before, { guarded: false, push: true, combo: false, hitstopMs: 0, stunMs: 240 }, 100, t);
    expect(r.c).toEqual(before);
    expect(r.stunMs).toBe(240);
  });

  it('C18: a tech while the window is open (jab 0, tech 300) closes it there; protection from 300', () => {
    const cut = cutStun(play([[0, jab]]).s, 300);
    expect(cut).toMatchObject({ until: 300, closedAt: 300 });
    expect(play([[1299, jab]], cut).steps[0].n).toBe(2);
    expect(play([[1300, jab]], cut).steps[0].n).toBe(1);
  });

  it('C18b: a tech after the window closed (closed 600, tech 1300) keeps closedAt: a hit at 2100 is N 1, 600', () => {
    const s = play([[0, jab]]).s;
    const cut = cutStun(s, 1300);
    expect(cut).toEqual(s);
    expect(play([[2100, jab]], cut).steps[0]).toMatchObject({ n: 1, stunMs: 600 });
    // A guard cancel ends only the blocked hitstun (stunUntil); it does not touch the combo state.
  });

  it('C19: a knock-out gives a new combo state: the first hit after the respawn is N 1', () => {
    expect(newCombo()).toMatchObject({ n: 0, real: 0 });
    expect(play([[5000, jab]]).steps[0].n).toBe(1);
  });

  it('C20: a cancelled smash is a combo hit: combo hitstun (its hitstop + 30 is resolveHit\'s, knockback.test)', () => {
    const cancelled: ComboHit = { ...smash, combo: true, hitstopMs: 142 };
    expect(play([[0, cancelled]]).steps[0].stunMs).toBe(600);
    expect(play([[0, jab], [300, cancelled]]).steps[1].stunMs).toBe(540);
  });

  it('C21: the second launcher in a window is a plain hit at 35°; a new window launches again; one bounce per window', () => {
    const launcher: ComboHit = { ...jab, launcher: true };
    const { s, steps } = play([[0, launcher], [300, launcher]]);
    expect(steps.map((x) => x.relaunch)).toEqual([false, true]);
    expect(play([[5000, launcher]], s).steps[0].relaunch).toBe(false);
    const spiked = play([[0, { ...jab, spike: true }]]).s;
    const first = comboBounce(spiked, t);
    expect(first.bounced).toBe(true);
    expect(comboBounce(first.c, t).bounced).toBe(false);
    const fresh = play([[5000, { ...jab, spike: true }]], first.c).s;
    expect(comboBounce(fresh, t).bounced).toBe(true);
    expect(comboBounce(play([[0, jab]]).s, t).bounced).toBe(false);
  });

  // PR #140 review (FR-010): the chase and its air move land inside the launcher's own stun, so the launcher must not decay.
  it('C21b: a launcher (not a relaunch) stuns the full stunMaxMs at any N; a relaunch decays like any hit', () => {
    const launcher: ComboHit = { ...jab, launcher: true };
    const { steps } = play([[0, jab], [300, jab], [600, launcher], [900, launcher]]);
    expect(steps.map((x) => x.stunMs)).toEqual([stun(1), stun(2), c.stunMaxMs, stun(4)]);
    expect(steps[3].relaunch).toBe(true);
  });

  it('C22: air hits 1, 4 and 7 in a window get gravity 1.15, 1.6 and 2 (the cap), to 2 decimals', () => {
    const air: ComboHit = { ...jab, airborne: true };
    const { steps } = play([[0, jab], ...every(100, 7, air, 100)]);
    expect(steps[0].g).toBeUndefined();
    expect([steps[1].g, steps[4].g, steps[7].g]).toEqual([1.15, 1.6, 2]);
  });

  it('C23: the FR-011 cancel path ends after 6 hits: the next move waits for dash\'s readyAt 2410, after the window closed at 1734', () => {
    const hits: [number, ComboHit][] = [
      [0, jab],
      [350, jab],
      [700, jab],
      [1050, { ...jab, hitstopMs: 150 }],
      [1200, { ...smash, combo: true, hitstopMs: 112 + t.cancel.hitstopBonusMs }],
      [1380, { ...jab, hitstopMs: t.hitstop.specialMs + t.cancel.hitstopBonusMs }],
    ];
    const { s, steps } = play(hits);
    expect(steps.map((x) => x.stunMs)).toEqual([600, 540, 486, 437, 394, 354]);
    expect(s).toMatchObject({ real: 6, until: 1734 });
    // One readyAt for every move (data-model): dash at 1380 + hitstop 230 + cooldown 800.
    const readyAt = 1380 + t.hitstop.specialMs + t.cancel.hitstopBonusMs + t.skills.dash.cooldownMs;
    expect(readyAt).toBe(2410);
    expect(play([[readyAt, jab]], s).steps[0]).toMatchObject({ real: 1 });
    // The gauge spent on dash (100) leaves less than quake's 300.
    expect(t.gauge.max - t.skills.dash.cost).toBeLessThan(t.skills.quake.cost);
  });
});

// mulberry32: a seeded generator without a dependency.
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

describe('property S (SC-004)', () => {
  it('50 seeded streams of 2,000 hits from 1~4 attackers: N ≤ 8, nothing lands in the break invulnerability, real ≤ N, a window opened 1000+ ms after the last closed is N 1', () => {
    const kinds: ComboHit[] = [jab, smash, blocked, { ...smash, combo: true }];
    for (let seed = 1; seed <= 50; seed++) {
      const rand = mulberry32(seed);
      const attackers = 1 + Math.floor(rand() * 4);
      const next = Array.from({ length: attackers }, () => Math.floor(rand() * 1500));
      let s = newCombo();
      let invulnUntil = 0;
      for (let i = 0; i < 2000; i++) {
        // The attacker who swings next; each waits 0~1500 ms between swings.
        const a = next.indexOf(Math.min(...next));
        const now = next[a];
        next[a] += Math.floor(rand() * 1501);
        // The server skips anyone still invulnerable (brawl-session targets).
        if (now < invulnUntil) continue;
        const hit = kinds[Math.floor(rand() * kinds.length)];
        const before = s;
        const r = comboHit(s, hit, now, t);
        s = r.c;
        expect(s.n, `seed ${seed} hit ${i}`).toBeLessThanOrEqual(c.maxHits);
        expect(s.real).toBeLessThanOrEqual(s.n);
        if (!hit.guarded && now >= before.until && now - before.closedAt >= c.protectMs) expect(s.n, `seed ${seed} hit ${i}`).toBe(1);
        if (r.invulnUntil !== null) {
          expect(s.n).toBe(c.maxHits);
          expect(r.invulnUntil).toBe(now + hit.hitstopMs + c.breakInvulnMs);
          invulnUntil = r.invulnUntil;
        }
      }
    }
  });
});
