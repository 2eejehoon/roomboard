// 007 FR-007~009, research R3: the arena blocks' look, made by this code (no asset file). One instanced mesh a kind; each
// instance's aTile picks its atlas tile, so a durability stage costs no draw call. At most 30 triangles a block (2,000 in 60k).
import { BufferGeometry, DataTexture, Float32BufferAttribute, InstancedBufferAttribute, InstancedMesh, LinearFilter, Matrix4, MeshStandardMaterial, SRGBColorSpace, Vector3 } from 'three';
import { cellKey, type Block, type BlockKind, type Cell, type Grid } from '../../../../core/brawl/arena.ts';
import { TUNING } from '../../../../core/brawl/tuning.ts';
import type { Vec3 } from '../../../../core/themes.ts';
import { BLOCK_KINDS } from '../../../brawl/input.ts';
import { LOOKS } from '../../../brawl/looks.ts';

// cols × cols tiles of tile² px: 256², under the 512² past which the budget wants GPU compression.
export const ATLAS = { tile: 64, cols: 4 } as const;

export const tileOf = (kind: BlockKind, stage: number) => LOOKS.blocks[kind].tile + stage;
export const stageOf = (hp: number, max: number, stages: number) => Math.min(stages - 1, Math.floor(((max - hp) * stages) / max));

// What changed between two grids: a block whose kind changed is gone and added again; one that lost hp is hit.
export function blockDelta(prev: Grid, next: Grid) {
  const gone: Block[] = [];
  const added: Block[] = [];
  const hit: Block[] = [];
  for (const [k, p] of prev) if (next.get(k)?.kind !== p.kind) gone.push(p);
  for (const [k, n] of next) {
    const p = prev.get(k);
    if (p?.kind !== n.kind) added.push(n);
    else if (p.hp !== n.hp) hit.push(n);
  }
  return { gone, added, hit };
}

// A 1 m box whose top edges are cut: 'chamfer' a small flat cut (stone), 'round' a wider cut to a top that bulges up to its
// middle (dirt). Faces do not share vertices, so each is flat-shaded; every face maps the whole tile.
export function blockGeometry(shape: 'round' | 'chamfer'): BufferGeometry {
  const [cut, bulge] = shape === 'round' ? [0.14, 0.05] : [0.07, 0];
  const mid = 0.5 - cut;
  const top = 0.5 - bulge;
  const a = 0.5 - cut;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const face = (pts: Vector3[], uvs: number[][]) => {
    const i = pos.length / 3;
    pts.forEach((p, k) => (pos.push(p.x, p.y, p.z), uv.push(...uvs[k]!)));
    for (let k = 1; k < pts.length - 1; k++) index.push(i, i + k, i + k + 1);
  };
  const up = new Vector3(0, 1, 0);
  for (const n of [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 0, -1), new Vector3(-1, 0, 0)]) {
    const right = up.clone().cross(n);
    const at = (out: number, side: number, y: number) => n.clone().multiplyScalar(out).addScaledVector(right, side).setY(y);
    face([at(0.5, -0.5, -0.5), at(0.5, 0.5, -0.5), at(0.5, 0.5, mid), at(0.5, -0.5, mid)], [[0, 0], [1, 0], [1, mid + 0.5], [0, mid + 0.5]]);
    face([at(0.5, -0.5, mid), at(0.5, 0.5, mid), at(a, a, top), at(a, -a, top)], [[0, mid + 0.5], [1, mid + 0.5], [1 - cut, 1], [cut, 1]]);
  }
  const corners = [new Vector3(-a, top, a), new Vector3(a, top, a), new Vector3(a, top, -a), new Vector3(-a, top, -a)];
  const cuv = [[cut, cut], [1 - cut, cut], [1 - cut, 1 - cut], [cut, 1 - cut]];
  if (bulge) for (let k = 0; k < 4; k++) face([corners[k]!, corners[(k + 1) % 4]!, new Vector3(0, 0.5, 0)], [cuv[k]!, cuv[(k + 1) % 4]!, [0.5, 0.5]]);
  else face(corners, cuv);
  face([new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, -0.5, -0.5), new Vector3(0.5, -0.5, 0.5), new Vector3(-0.5, -0.5, 0.5)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Seeded so the same code paints the same atlas (FR-003).
export function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// RGBA rows from the bottom (DataTexture, no flip): dirt is grain and pebbles, stone is a brick course with mortar, and each
// stone stage adds cracks to the one before it (US1-2·3: told apart by pattern and brightness, not only colour).
export function atlasPixels(): Uint8Array {
  const size = ATLAS.cols * ATLAS.tile;
  const px = new Uint8Array(size * size * 4).fill(255);
  const paint = (t: number, f: (x: number, y: number) => number[]) => {
    const [tx, ty] = [t % ATLAS.cols, Math.floor(t / ATLAS.cols)];
    for (let y = 0; y < ATLAS.tile; y++)
      for (let x = 0; x < ATLAS.tile; x++) px.set(f(x, y).map((v) => Math.max(0, Math.min(255, Math.round(v)))), ((ty * ATLAS.tile + y) * size + tx * ATLAS.tile + x) * 4);
  };
  const T = ATLAS.tile;
  const dirt = rgb(LOOKS.blocks.dirt.color);
  const rand = mulberry32(7);
  const grain = Array.from({ length: T * T }, () => rand() * 2 - 1);
  const pebbles = Array.from({ length: 9 }, () => [rand() * T, rand() * T, 2 + rand() * 3, rand() < 0.5 ? 0.75 : 1.2]);
  paint(tileOf('dirt', 0), (x, y) => {
    const p = pebbles.find(([px0, py0, r]) => (x - px0!) ** 2 + (y - py0!) ** 2 < r! ** 2);
    return dirt.map((c) => c * (p ? p[3]! : 1) + grain[y * T + x]! * 14).concat(255);
  });
  const stone = rgb(LOOKS.blocks.stone.color);
  const cracks: [number, number][][] = Array.from({ length: (LOOKS.blocks.stone.stages - 1) * 2 }, () => {
    let [x, y] = [T / 2 + (rand() - 0.5) * T * 0.6, T / 2 + (rand() - 0.5) * T * 0.6];
    const a = rand() * Math.PI * 2;
    return Array.from({ length: 26 }, () => ((x += Math.cos(a) + (rand() - 0.5) * 1.6), (y += Math.sin(a) + (rand() - 0.5) * 1.6), [Math.round(x), Math.round(y)] as [number, number]));
  });
  for (let s = 0; s < LOOKS.blocks.stone.stages; s++) {
    const cracked = new Set(cracks.slice(0, s * 2).flat().map(([x, y]) => `${x},${y}`));
    paint(tileOf('stone', s), (x, y) => {
      const row = Math.floor(y / (T / 2));
      const mortar = y % (T / 2) < 2 || (x + (row % 2) * (T / 4)) % (T / 2) < 2;
      const k = cracked.has(`${x},${y}`) ? 0.35 : mortar ? 0.65 : 1;
      return stone.map((c) => c * k + grain[y * T + x]! * 8).concat(255);
    });
  }
  return px;
}

// One material for every kind; aTile (per instance) moves the face's uv into its tile.
export function blockMaterial(): MeshStandardMaterial {
  const size = ATLAS.cols * ATLAS.tile;
  const map = new DataTexture(atlasPixels(), size, size);
  map.colorSpace = SRGBColorSpace;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const material = new MeshStandardMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTile;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = (vec2(mod(aTile, ${ATLAS.cols}.0), floor(aTile / ${ATLAS.cols}.0)) + clamp(uv, 0.02, 0.98)) / ${ATLAS.cols}.0;`);
  };
  return material;
}

// One mesh a kind, made once with room for every cell (capacity), so a change rewrites only the instances of the cells that changed.
export type BlockMesh = { mesh: InstancedMesh; cells: string[] };
export function blockMeshes(capacity: number): Record<BlockKind, BlockMesh> {
  const material = blockMaterial();
  const one = (kind: BlockKind): BlockMesh => {
    const geometry = blockGeometry(LOOKS.blocks[kind].shape);
    geometry.setAttribute('aTile', new InstancedBufferAttribute(new Float32Array(capacity), 1));
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // its bounding sphere would go stale as blocks come and go
    return { mesh, cells: [] };
  };
  return Object.fromEntries(BLOCK_KINDS.map((k) => [k, one(k)])) as Record<BlockKind, BlockMesh>;
}

// Shows next where prev was shown: a gone block's slot takes the kind's last instance; only written slots are marked for upload.
export function updateBlocks(parts: Record<BlockKind, BlockMesh>, prev: Grid, next: Grid, centre: (cell: Cell) => Vec3): void {
  const { gone, added, hit } = blockDelta(prev, next);
  const touched = new Map<BlockMesh, Set<number>>();
  const m = new Matrix4();
  const write = (p: BlockMesh, i: number, b: Block) => {
    p.mesh.setMatrixAt(i, m.makeTranslation(...centre(b.cell)));
    p.mesh.geometry.getAttribute('aTile').setX(i, tileOf(b.kind, stageOf(b.hp, TUNING.block.hp[b.kind], LOOKS.blocks[b.kind].stages)));
    touched.set(p, (touched.get(p) ?? new Set()).add(i));
  };
  for (const b of gone) {
    const p = parts[b.kind];
    const i = p.cells.indexOf(cellKey(b.cell));
    const last = p.cells.pop()!;
    if (i < p.cells.length) {
      p.cells[i] = last;
      const moved = next.get(last)?.kind === b.kind ? next.get(last)! : prev.get(last)!;
      write(p, i, moved);
    }
    touched.set(p, touched.get(p) ?? new Set());
  }
  for (const b of added) write(parts[b.kind], parts[b.kind].cells.push(cellKey(b.cell)) - 1, b);
  for (const b of hit) write(parts[b.kind], parts[b.kind].cells.indexOf(cellKey(b.cell)), b);
  for (const [p, at] of touched) {
    p.mesh.count = p.cells.length;
    const tile = p.mesh.geometry.getAttribute('aTile') as InstancedBufferAttribute;
    // Ranges pile up until three uploads them on the next render and clears them itself: two changes in one frame both reach
    // the GPU. The first fill (nothing shown before) has no ranges, so the whole buffer goes up once.
    if (prev.size)
      for (const i of at) {
        p.mesh.instanceMatrix.addUpdateRange(i * 16, 16);
        tile.addUpdateRange(i, 1);
      }
    p.mesh.instanceMatrix.needsUpdate = tile.needsUpdate = true;
  }
}
