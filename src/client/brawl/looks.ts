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
  },
} as const;
