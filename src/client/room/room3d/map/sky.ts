// 007 FR-011: the arena's sky and backdrop, made by this code (no asset file). The sky is one dome coloured from the theme's
// horizon to its sky overhead and, fainter, below; unlit, unfogged, behind everything. The scenery is far islands and clouds
// around and under the horizon, where a phone's downward view sees past the plate, hazier with distance; one unlit mesh that
// takes the fog. With fog (an outdoor theme), the scenery stays inside it (spec Edge Cases: nothing is drawn past the fog).
// Seeded (FR-003). Two draws.
import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Mesh, MeshBasicMaterial, SphereGeometry, BackSide } from 'three';
import { TUNING } from '../../../../core/brawl/tuning.ts';
import type { Look } from '../../../../core/themes.ts';
import { LOOKS } from '../../../brawl/looks.ts';
import { mulberry32 } from './blocks.ts';

const RADIUS = 300; // past the island and everything in the arena, inside the default camera's far plane (1000)
// The arena's middle at its floor, so the backdrop sits around it.
const CENTRE = TUNING.arena.origin.map((o, i) => o + (i === 1 ? 0 : (TUNING.arena.size[i]! * TUNING.block.size) / 2));

function vertexColoured(parts: [BufferGeometry, (y: number) => Color, number[], number[]][]): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  for (const [g, colour, at, scale] of parts) {
    const p = (g.index ? g.toNonIndexed() : g).getAttribute('position'); // polyhedra (the clouds) come non-indexed
    for (let i = 0; i < p.count; i++) {
      const v = [p.getX(i), p.getY(i), p.getZ(i)];
      pos.push(...v.map((x, k) => CENTRE[k]! + at[k]! + x * scale[k]!));
      col.push(...colour(v[1]!).toArray());
    }
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('color', new Float32BufferAttribute(col, 3));
  return out;
}

export function skyGeometry({ sky, horizon }: Look['arena']): BufferGeometry {
  const [top, low] = [new Color(sky), new Color(horizon)];
  const c = new Color();
  const tint = (y: number) => (y >= 0 ? c.lerpColors(low, top, (y / RADIUS) ** 0.6) : c.lerpColors(low, top, (-y / RADIUS) ** 0.8 * 0.5));
  return vertexColoured([[new SphereGeometry(RADIUS, 16, 12), tint, [0, 0, 0], [1, 1, 1]]]);
}

type Range = [number, number];
// Where the scenery goes: [distance from the arena's middle, height, size] ranges. Inside a fog, near enough that no point is
// past it seen from any corner of the arena (tests/client/map-island.test.ts), small enough to clear the island's rim.
const LAYOUT: Record<'open' | 'fog', Record<'islands' | 'low' | 'high', [Range, Range, Range]>> = {
  open: { islands: [[80, 170], [-12, 2], [5, 14]], low: [[45, 165], [-34, -22], [4, 12]], high: [[45, 165], [4, 14], [4, 12]] },
  fog: { islands: [[19, 21], [-5, 0], [2, 3]], low: [[0, 10], [-20, -14], [2, 3.5]], high: [[19, 20], [3, 6], [1.5, 2]] },
};

export function sceneryGeometry({ horizon }: Look['arena'], fogFar?: number): BufferGeometry {
  const layout = LAYOUT[fogFar === undefined ? 'open' : 'fog'];
  const low = new Color(horizon);
  const rand = mulberry32(LOOKS.island.seed + 1);
  const pick = ([a, b]: Range) => a + rand() * (b - a);
  const [grass, rock, cloud] = [new Color(LOOKS.island.grass), new Color(LOOKS.island.rock), new Color('#ffffff')];
  const c = new Color();
  const parts: Parameters<typeof vertexColoured>[0] = [];
  const around = (a: number, r: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
  // Far islands: a grass cap on a rock cone (the lower half of a sphere), hazier the farther.
  for (let i = 0; i < 7; i++) {
    const [r, y, size] = layout.islands.map(pick) as [number, number, number];
    const haze = 0.35 + (0.3 * (r - layout.islands[0][0])) / (layout.islands[0][1] - layout.islands[0][0]);
    const cone = new SphereGeometry(1, 7, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    parts.push([cone, (v) => c.copy(v > -0.05 ? grass : rock).lerp(low, haze), around((i / 7) * Math.PI * 2 + rand() * 0.6, r, y), [size, size * 1.6, size]]);
  }
  // Clouds: flattened lumps, a few around eye level and more below the plate.
  for (let i = 0; i < 18; i++) {
    const [r, y, size] = (i < 5 ? layout.high : layout.low).map(pick) as [number, number, number];
    const shade = 0.25 + rand() * 0.2;
    parts.push([new IcosahedronGeometry(1, 0), () => c.copy(cloud).lerp(low, shade), around(rand() * Math.PI * 2, r, y), [size * 1.6, size * 0.45, size]]);
  }
  return vertexColoured(parts);
}

// The dome is drawn first and writes no depth, so everything in the arena draws over it.
export function skyMesh(arena: Look['arena']): Mesh {
  const mesh = new Mesh(skyGeometry(arena), new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

export function sceneryMesh(arena: Look['arena'], fogFar?: number): Mesh {
  return new Mesh(sceneryGeometry(arena, fogFar), new MeshBasicMaterial({ vertexColors: true }));
}
