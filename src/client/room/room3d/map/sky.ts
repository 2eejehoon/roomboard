// 007 FR-011: the arena's sky and backdrop, made by this code (no asset file), one unlit mesh (one draw). A dome coloured from the
// theme's horizon to its sky overhead and, fainter, below; far islands and clouds around and under the horizon, where a phone's
// downward view sees past the plate, fading into the horizon colour with distance. Seeded (FR-003).
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, IcosahedronGeometry, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import type { Look } from '../../../../core/themes.ts';
import { TUNING } from '../../../../core/brawl/tuning.ts';
import { LOOKS } from '../../../brawl/looks.ts';
import { mulberry32 } from './blocks.ts';

const RADIUS = 300; // past the island and everything in the arena, inside the default camera's far plane (1000)
// The arena's middle at its floor, so the backdrop sits around it.
const CENTRE = TUNING.arena.origin.map((o, i) => o + (i === 1 ? 0 : (TUNING.arena.size[i]! * TUNING.block.size) / 2));

export function skyGeometry({ sky, horizon }: Look['arena']): BufferGeometry {
  const [top, low] = [new Color(sky), new Color(horizon)];
  const pos: number[] = [];
  const col: number[] = [];
  const c = new Color();
  const add = (g: BufferGeometry, colour: (y: number) => Color, at: number[] = [0, 0, 0], scale: number[] = [1, 1, 1]) => {
    const p = g.toNonIndexed().getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const v = [p.getX(i), p.getY(i), p.getZ(i)];
      pos.push(...v.map((x, k) => CENTRE[k]! + at[k]! + x * scale[k]!));
      col.push(...colour(v[1]!).toArray());
    }
  };
  add(new SphereGeometry(RADIUS, 16, 12), (y) => (y >= 0 ? c.lerpColors(low, top, (y / RADIUS) ** 0.6) : c.lerpColors(low, top, (-y / RADIUS) ** 0.8 * 0.5)));

  const rand = mulberry32(LOOKS.island.seed + 1);
  const [grass, rock, cloud] = [new Color(LOOKS.island.grass), new Color(LOOKS.island.rock), new Color('#ffffff')];
  // Far islands: a grass cap on a rock cone, hazier the farther.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.6;
    const far = 80 + rand() * 90;
    const size = 5 + rand() * 9;
    const haze = 0.35 + (far - 80) / 200;
    const cone = new SphereGeometry(1, 7, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2); // the lower half: a rounded cone
    add(cone, (y) => c.copy(y > -0.05 ? grass : rock).lerp(low, haze), [Math.cos(a) * far, -12 + rand() * 14, Math.sin(a) * far], [size, size * 1.6, size]);
  }
  // Clouds: flattened lumps, a few around eye level and a sea of them below the plate.
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2;
    const far = 45 + rand() * 120;
    const size = 4 + rand() * 8;
    add(new IcosahedronGeometry(1, 0), () => c.copy(cloud).lerp(low, 0.25 + rand() * 0.2), [Math.cos(a) * far, i < 5 ? 4 + rand() * 10 : -22 - rand() * 12, Math.sin(a) * far], [size * 1.6, size * 0.45, size]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

// Unlit, unfogged, drawn first and writing no depth, so everything in the arena draws over it; inside its own buffer the dome
// comes first, then the far islands, then the clouds.
export function skyMesh(arena: Look['arena']): Mesh {
  const mesh = new Mesh(skyGeometry(arena), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false, depthWrite: false }));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}
