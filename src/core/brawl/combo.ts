// The combo window of the fighter being hit (006 FR-010·011·012·021, data-model "ComboState" 1~5). Windows open and close by time
// only (R2): no event, the next hit compares. Pure: every function returns a new state.
import { roundTo } from './knockback.ts';
import type { Tuning } from './tuning.ts';

export type ComboState = {
  n: number; // decay count N, 0 = no window yet
  real: number; // hits that landed in this window (FR-021·FR-023)
  until: number; // this window's hitstun end; open while now < until
  closedAt: number; // when the window closes (closed): the protection counts from here
  capped: boolean; // the last window closed at maxHits
  launches: number;
  bounces: number;
  airHits: number;
  spiked: boolean; // the current flight started from a spike (a landing bounces, FR-009)
};
// guarded: blocked (table P "막음"). push: a guard-cancel or burst push. combo: a combo move or a cancelled one (FR-010).
// stunMs: the 004 hitstun of this hit (resolveHit), for a lone hit, a block and a push.
export type ComboHit = { guarded: boolean; push?: boolean; combo: boolean; hitstopMs: number; stunMs: number; airborne?: boolean; launcher?: boolean; spike?: boolean };
// g: the gravity scale for an air hit (FR-008). relaunch: a launcher after the window's launches is a plain hit at relaunchAngleDeg.
export type ComboResult = { c: ComboState; stunMs: number; invulnUntil: number | null; g?: number; relaunch: boolean };

export const newCombo = (): ComboState => ({ n: 0, real: 0, until: 0, closedAt: 0, capped: false, launches: 0, bounces: 0, airHits: 0, spiked: false });

export function comboHit(c: ComboState, hit: ComboHit, now: number, t: Tuning): ComboResult {
  const k = t.combo;
  // 1. A block or a push leaves the window alone, with the 004 hitstun.
  if (hit.guarded || hit.push) return { c, stunMs: hit.stunMs, invulnUntil: null, relaunch: false };
  const open = now < c.until;
  // 2. inside the window, 3. a new window (counted on within the protection, data-model 3).
  const next: ComboState = open
    ? { ...c, n: c.n + 1, real: c.real + 1 }
    : {
        ...c,
        n: c.n > 0 && now - c.closedAt < k.protectMs ? (c.capped ? k.protectStartN : c.n + 1) : 1,
        real: 1,
        launches: 0,
        bounces: 0,
        airHits: 0,
      };
  next.spiked = !!hit.spike;
  const relaunch = !!hit.launcher && next.launches >= k.launches;
  if (hit.launcher && !relaunch) next.launches++;
  let g: number | undefined;
  if (hit.airborne) {
    next.airHits++;
    g = roundTo(Math.min(k.gravityMax, 1 + k.gravityPerHit * next.airHits), t.precision.p);
  }
  // 4. The cap stuns only the hitstop, then the break invulnerability; else the decayed stun, never under the hitstop. A launcher
  // that is not a relaunch does not decay, so the chase and its air move still land inside its stun (FR-010).
  let stunMs: number;
  let invulnUntil: number | null = null;
  if (next.n >= k.maxHits) {
    stunMs = hit.hitstopMs;
    next.capped = true;
    next.closedAt = invulnUntil = now + stunMs + k.breakInvulnMs;
  } else {
    const base = hit.combo ? k.stunMaxMs : hit.stunMs;
    stunMs = Math.max(hit.hitstopMs, Math.round(base * (hit.launcher && !relaunch ? 1 : k.decay ** (next.n - 1))));
    next.capped = false;
    next.closedAt = now + stunMs;
  }
  // 5.
  next.until = now + stunMs;
  return { c: next, stunMs, invulnUntil, ...(g !== undefined && { g }), relaunch };
}

// A burst or a tech at `at` ends an open window there (not the break invulnerability after a cap). After the window closed,
// a tech does not move closedAt (it would lengthen the protection).
export const cutStun = (c: ComboState, at: number): ComboState => (!c.capped && at < c.until ? { ...c, until: at, closedAt: at } : c);

// FR-021: in a window, with at least minHits real hits and the stamina.
export const canBurst = (c: ComboState, now: number, stamina: number, t: Tuning) => now < c.until && c.real >= t.burst.minHits && stamina >= t.burst.stamina;

// FR-009: a spiked flight landing on a block top bounces once per window.
export function comboBounce(c: ComboState, t: Tuning): { c: ComboState; bounced: boolean } {
  const bounced = c.spiked && c.bounces < t.combo.bounces;
  return { c: bounced ? { ...c, bounces: c.bounces + 1 } : c, bounced };
}
