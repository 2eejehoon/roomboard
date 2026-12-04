// 007 FR-010, precedent 2026-12-02-island-pit: the island under the arena plate, made by this code (no asset file). Looks only: no
// collider, ARENA untouched. A grass rim within the shadow margin around the plate, earth and rock tapering below. Under the floor
// it is a pit down to the knock-out height, so a broken floor shows a drop and a fall is seen until the knock-out.
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import type { Arena } from '../../../../core/brawl/arena.ts';
import { LOOKS } from '../../../brawl/looks.ts';
import { SHADOW } from '../lights.ts';
import { mulberry32 } from './blocks.ts';

const SEGMENTS = 48;

export function islandGeometry(arena: Arena): BufferGeometry {
  const [x0, y0, z0] = arena.origin;
  const [w, , d] = arena.size.map((n) => n * arena.cellSize);
  const [cx, cz] = [x0 + w / 2, z0 + d / 2];
  const half = Math.min(w, d) / 2;
  const m = SHADOW.margin;
  const { grass, earth, rock } = LOOKS.island;
  // The profile from the pit's middle out over the rim and down to the tip: [offset from the plate edge (out +), height, colour, jitter].
  const rings: [number, number, string, number][] = [
    [-half, arena.koY, earth, 0],
    [-m, arena.koY, earth, 0],
    [-0.6, y0 - 0.6, earth, 0],
    [0.2, y0 - 0.15, grass, 0],
    [m - 0.4, y0 - 0.35, grass, 0],
    [m - 0.2, y0 - 1.2, earth, 0],
    [1.3, y0 - 3.5, earth, 0.4],
    [-1, arena.koY - 1, rock, 0.6],
    [-6, y0 - 13, rock, 0.6],
    [-half, y0 - 17, rock, 0],
  ];
  const rand = mulberry32(LOOKS.island.seed);
  // A rounded square (superellipse) out from the plate's edge by `out`; jitter only pulls in, so the rim stays in the margin.
  const ring = ([out, y, , jitter]: (typeof rings)[number]) =>
    Array.from({ length: SEGMENTS }, (_, j) => {
      const a = (j / SEGMENTS) * Math.PI * 2;
      const r = 1 - rand() * jitter * 0.1;
      const f = (v: number) => Math.sign(v) * Math.abs(v) ** 0.2;
      return [cx + (w / 2 + out) * f(Math.cos(a)) * r, y + (rand() - 0.5) * jitter, cz + (d / 2 + out) * f(Math.sin(a)) * r];
    });
  const pts = rings.map(ring);
  const pos: number[] = [];
  const col: number[] = [];
  const c = new Color();
  for (let i = 0; i + 1 < rings.length; i++)
    for (let j = 0; j < SEGMENTS; j++) {
      const [a, b, p, q] = [pts[i]![j]!, pts[i]![(j + 1) % SEGMENTS]!, pts[i + 1]![j]!, pts[i + 1]![(j + 1) % SEGMENTS]!];
      // Each face its own shade of its band's colour, flat (faces share no vertices).
      for (const tri of [[a, b, p], [b, q, p]]) {
        c.set(rings[i + 1]![2]).multiplyScalar(0.88 + rand() * 0.2);
        for (const v of tri) {
          pos.push(...v);
          col.push(c.r, c.g, c.b);
        }
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// One draw; it takes the blocks' and fighters' shadows but casts none (the shadow pass stays within the main pass).
export function islandMesh(arena: Arena): Mesh {
  const mesh = new Mesh(islandGeometry(arena), new MeshStandardMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}
