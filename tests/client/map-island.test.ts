import { describe, expect, it } from 'vitest';
import { makeArena } from '../../src/core/brawl/arena.ts';
import { TUNING } from '../../src/core/brawl/tuning.ts';
import { THEME_IDS, THEMES } from '../../src/core/themes.ts';
import { SHADOW } from '../../src/client/room/room3d/lights.ts';
import { islandGeometry } from '../../src/client/room/room3d/map/island.ts';
import { sceneryGeometry, skyGeometry } from '../../src/client/room/room3d/map/sky.ts';
import { BUDGET } from '../bench/perf-scene/budget.ts';

// 007 FR-010·011, judgement unchanged: the island is looks only (no collider, ARENA untouched), stays out of where people play
// and fall, and fits the island-and-sky share of the arena budget. Precedent 2026-12-02-island-pit.
const ARENA = makeArena(TUNING);
const [x0, y0, z0] = ARENA.origin;
const [w, , d] = ARENA.size.map((n) => n * ARENA.cellSize);
const points = (g: ReturnType<typeof islandGeometry>) => {
  const p = g.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)] as const);
};
const tris = (g: ReturnType<typeof islandGeometry>) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

describe('island', () => {
  const island = islandGeometry(ARENA);
  const pts = points(island);

  it('nothing reaches the floor blocks: every point is at or below the floor bottom', () => {
    expect(Math.max(...pts.map(([, y]) => y))).toBeLessThanOrEqual(y0);
  });

  // PR #133 review: an edge or corner cell broken too, so the pit wall stands at the plate's edge, not inside it.
  it('under the whole floor there is only the pit floor at the knock-out height: any broken cell shows a drop', () => {
    const under = pts.filter(([x, , z]) => x > x0 && x < x0 + w && z > z0 && z < z0 + d);
    expect(under.length).toBeGreaterThan(0);
    expect(Math.max(...under.map(([, y]) => y))).toBeLessThanOrEqual(ARENA.koY);
  });

  it('the rim around the plate stays inside the shadow margin, where it takes shadows', () => {
    const m = SHADOW.margin;
    for (const [x, , z] of pts) {
      expect(x).toBeGreaterThanOrEqual(x0 - m);
      expect(x).toBeLessThanOrEqual(x0 + w + m);
      expect(z).toBeGreaterThanOrEqual(z0 - m);
      expect(z).toBeLessThanOrEqual(z0 + d + m);
    }
  });

  it('island and sky together stay in the island-and-sky triangle share', () => {
    expect(tris(island) + tris(skyGeometry(THEMES.cafe.look.arena)) + tris(sceneryGeometry(THEMES.cafe.look.arena))).toBeLessThanOrEqual(BUDGET.arenaTris.islandTris);
  });

  it('grass, earth and rock: at least three colours', () => {
    const c = island.getAttribute('color');
    const colours = new Set(Array.from({ length: c.count }, (_, i) => [c.getX(i), c.getY(i), c.getZ(i)].map((v) => v.toFixed(2)).join()));
    expect(colours.size).toBeGreaterThanOrEqual(3);
  });

  it('the same code makes the same island (seeded)', () => {
    expect(points(islandGeometry(ARENA))).toEqual(pts);
  });
});

describe.each(THEME_IDS)('%s sky', (id) => {
  it('goes from the sky colour overhead to the horizon colour, not one plain colour', () => {
    const g = skyGeometry(THEMES[id].look.arena);
    const c = g.getAttribute('color');
    const p = g.getAttribute('position');
    const top = [...Array(p.count).keys()].reduce((a, i) => (p.getY(i) > p.getY(a) ? i : a), 0);
    const low = [...Array(p.count).keys()].reduce((a, i) => (p.getY(i) < p.getY(a) ? i : a), 0);
    expect([c.getX(top), c.getY(top), c.getZ(top)]).not.toEqual([c.getX(low), c.getY(low), c.getZ(low)]);
  });
});

// spec Edge Cases: an outdoor theme draws nothing past its fog. The far islands and clouds stay inside it (and take the fog).
describe('scenery with fog', () => {
  const look = THEMES.garden.look;
  it('nothing lies past the fog, seen from anywhere in the arena', () => {
    if (look.kind !== 'outdoor') throw new Error('garden is outdoor');
    const p = sceneryGeometry(look.arena, look.fog.far).getAttribute('position');
    const corners = [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]];
    const eye = y0 + 2; // about where the camera is, above the floor
    const farthest = Math.max(...Array.from({ length: p.count }, (_, i) => Math.max(...corners.map(([x, z]) => Math.hypot(p.getX(i) - x!, p.getY(i) - eye, p.getZ(i) - z!)))));
    expect(farthest).toBeLessThanOrEqual(look.fog.far);
  });
});
