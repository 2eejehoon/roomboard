// The brawl tuning table (FR-030, data-model.md "조정표"): every number the rules use. Core functions take it as an argument.
// 006 adds height, area, combo, tier and cost (data-model "기술 표"). combo: 'cancelOnly' gives combo hitstun only when cancelled into.
const weak = { reach: 1.2, cooldownMs: 350, combo: true, tier: 0 } as const;
const strong = { reach: 1.4, cooldownMs: 800, combo: true, tier: 1 } as const;
const jab = { damage: 3, base: 1, growth: 0.1, angleDeg: 0, ...weak, height: 'high', area: 'line' } as const;
const launch = { damage: 8, base: 5, growth: 0.6, angleDeg: 85, ...strong, height: 'mid', area: 'line' } as const;

export const TUNING = {
  skills: {
    jab1: jab,
    jab2: jab,
    jab3: { ...jab, damage: 5, base: 4, growth: 0.5, angleDeg: 30 },
    lowKick: { damage: 4, base: 1.5, growth: 0.2, angleDeg: 0, ...weak, height: 'low', area: 'line' },
    airJab: { damage: 3, base: 1, growth: 0.1, angleDeg: 0, ...weak, height: 'mid', area: 'line' },
    push: { damage: 6, base: 5, growth: 0.7, angleDeg: 20, ...weak, height: 'mid', area: 'line' },
    rise: { damage: 5, base: 4, growth: 0.5, angleDeg: 80, ...weak, height: 'mid', area: 'line' },
    lowSweep: { damage: 5, base: 3, growth: 0.4, angleDeg: 10, ...weak, height: 'low', area: 'line' },
    smash: { damage: [12, 22], base: 6, growth: 1.2, angleDeg: 35, ...strong, combo: 'cancelOnly', height: 'mid', area: 'line' },
    airSmash: { damage: 10, base: 5, growth: 0.9, angleDeg: 30, ...strong, height: 'mid', area: 'line' },
    launcher: launch,
    airLauncher: launch,
    sweep: { damage: 9, base: 4, growth: 0.7, angleDeg: 15, ...strong, combo: 'cancelOnly', height: 'low', area: 'wide' },
    spike: { damage: 11, base: 6, growth: 1, angleDeg: -70, ...strong, height: 'mid', area: 'line' },
    throw: { damage: 10, base: 5, growth: 0.9, angleDeg: 45, reach: 1, cooldownMs: 600, combo: false, tier: 1, height: 'grab', area: 'line' },
    // reach of dash counts from where the dash ends (R6).
    dash: { damage: 14, base: 7, growth: 1.1, angleDeg: 30, reach: 1.2, cooldownMs: 800, combo: true, tier: 2, cost: 100, height: 'mid', area: 'line' },
    quake: { damage: 20, base: 9, growth: 1.3, angleDeg: 60, reach: 2, cooldownMs: 800, combo: true, tier: 3, cost: 300, height: 'low', area: 'around' },
  },
  area: { wideArcDeg: 180, lineHalfWidth: 0.5 },
  sidestep: { distance: 1, ms: 200 },
  chase: { windowMs: 500, leadMs: 300 },
  combo: {
    launches: 1,
    relaunchAngleDeg: 35,
    bounces: 1,
    gravityPerHit: 0.15,
    gravityMax: 2,
    stunMaxMs: 600,
    decay: 0.9,
    maxHits: 8,
    breakInvulnMs: 500,
    protectMs: 1000,
    protectStartN: 6,
    chainSpeedScale: 0.25,
  },
  cancel: { windowMs: 150, hitstopBonusMs: 30 },
  dash: { cells: 2, ms: 200 },
  gauge: { bar: 100, max: 300, perDealt: 2, perTaken: 3 },
  guardCancel: { extraMs: 250, cost: 100, strength: 8, angleDeg: 10 },
  burst: { stamina: 50, radius: 1.5, strength: 6, angleDeg: 30, invulnMs: 200, minHits: 2 },
  touch: { pushFraction: 0.5 },
  reachSlack: 0.3,
  weight: 100,
  weightBase: 100,
  hitstunMsPerStrength: 40,
  hitstunMaxMs: 300,
  guard: { reduction: 0.8, arcDeg: 120 },
  roll: { invulnMs: 300, stamina: 15 },
  stamina: { max: 100, perSec: 10 },
  jabChainMs: 400,
  smashChargeMs: 1000,
  respawnMs: 3000,
  hitstop: { minMs: 30, maxMs: 150, msPerStrength: 4, finisherStrength: 30, specialMs: 200, superMs: 300 },
  damageColor: { yellowFrom: 50, redFrom: 100 },
  block: { size: 1, hp: { dirt: 1, stone: 4 } },
  wall: { breakAt: { dirt: 3, stone: 10 }, bounce: 0.5, damagePerStrength: 0.5, techWindowMs: 200 },
  steerMaxDeg: 15,
  air: { jumps: 1, recovers: 1, jumpSpeed: 8, recoverSpeed: 12 },
  gravity: 20,
  koDepth: 10,
  fallMaxMs: 3000,
  match: { stocks: 3, limitMs: 300_000 },
  speedPerStrength: 0.6,
  blockRate: 4,
  stepMs: 1000 / 60,
  groundFriction: 6,
  damageMax: 999,
  jabSteps: 3,
  precision: { p: 2, v: 3 },
  msPerSec: 1000,
  degPerHalfTurn: 180,
  // 005 FR-013·014 (data-model "조정표"): body clip lengths; a look only, no judgement reads them.
  pose: { flyFrom: 20, jumpUpMs: 100, landMs: 150, guardInMs: 80, bounceMs: 100, techMs: 300, getUpMs: 400, placeMs: 250, chargeLostMs: 1000, blendMs: 100 },
  arena: {
    size: [24, 12, 24],
    origin: [20, 0, 0],
    starts: [
      [4, 1, 4],
      [19, 1, 4],
      [4, 1, 19],
      [19, 1, 19],
    ],
    exit: [0, 1, 12],
  },
} as const;

// Numbers widened (tuples kept) so a test can pass a copy with other values (SC-005).
type Widen<T> = T extends number ? number : { readonly [K in keyof T]: Widen<T[K]> };
export type Tuning = Widen<typeof TUNING>;
