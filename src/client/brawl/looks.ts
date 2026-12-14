// What the brawl looks like (FR-030a, data-model.md "LOOKS"): screens read colours, models and timings of looks only here.
// Changing these changes no judgement, tuning or unit test.
export const LOOKS = {
  // 007 FR-008·009: color is also the 2D side view's; shape and the atlas tiles (tile + stage) are the 3D block's. stages: one
  // look per durability step, at most the kind's hp (stageOf).
  blocks: {
    dirt: { color: '#8b5e3c', shape: 'round', tile: 0, stages: 1 },
    stone: { color: '#9a9ea6', shape: 'chamfer', tile: 1, stages: 4 },
  },
  arena: { boundary: '#f2c14e', exit: '#3fb68b', entrance: '#4a90d9' },
  flight: { catchUpMs: 150 },
  swing: { color: '#fff4c2', size: 0.25, durationMs: 120 },
  trail: { width: 4, color: '#ffd166' },
  // Readable on the label's dark chip over any sky, and on the 2D side view's dark background.
  damageText: { background: 'rgba(0,0,0,0.75)', colors: { white: '#ffffff', yellow: '#ffd60a', red: '#ff8a8a' } },
  shake: { strengthFrom: 20, amplitude: 0.15, durationMs: 200 },
  // The struck body (body.ts): white through the hitstop then fading over flashMs; squashed by strength (up to squashMax) and
  // wobbling back like jelly; a spark at the chest; a launch that flies tumbles `turns` times over tumbleMs.
  hit: {
    flashMs: 120,
    squashBase: 0.08,
    squashPerStrength: 0.006,
    squashMax: 0.28,
    wobbleMs: 360,
    wobbleHz: 7,
    sparkMs: 260,
    sparkSize: 0.55,
    sparkColor: '#fff1a8',
    ringColor: '#ffffff',
    guardColor: '#8fd3ff',
    tumbleMs: 520,
    turns: 1,
    // Each move's spark (sparkOf): a light jab a small white star; a finisher or a smash a big orange burst with a double ring;
    // a launcher a streak up, a spike a streak down. size scales sparkSize.
    kinds: {
      light: { color: '#ffffff', size: 0.7, ring: false },
      heavy: { color: '#ffae3b', size: 1.5, ring: true },
      up: { color: '#9fe8ff', size: 1.3, ring: false },
      down: { color: '#ff5d73', size: 1.4, ring: true },
    },
  },
  // 006 FR-023 (T020): "N HIT" over the one being comboed from the second real hit, kept lingerMs after their stun ends.
  comboHit: { lingerMs: 600, popMs: 120, color: '#ffe14d', from: 2 },
  // A finisher (store FINISHERS) that lands narrows the view for a beat and shakes harder; a floor bounce sends a ring along the
  // floor from where it struck.
  finish: { fovKick: 9, durationMs: 260, shake: 0.3 },
  shock: { durationMs: 320, size: 1.6, color: '#fff4c2' },
} as const;
