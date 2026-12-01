import { describe, expect, it } from 'vitest';
import { cellKey, type Block, type Grid } from '../../src/core/brawl/arena.ts';
import { TUNING } from '../../src/core/brawl/tuning.ts';
import { BLOCK_KINDS } from '../../src/client/brawl/input.ts';
import { LOOKS } from '../../src/client/brawl/looks.ts';
import { Matrix4, Vector3, type BufferAttribute } from 'three';
import { ATLAS, atlasPixels, blockDelta, blockGeometry, blockMeshes, stageOf, tileOf, updateBlocks } from '../../src/client/room/room3d/map/blocks.ts';
import { BUDGET } from '../bench/perf-scene/budget.ts';

// 007 FR-007~009, research R3: what a block looks like, kept inside the scene budget.
const grid = (...blocks: Block[]): Grid => new Map(blocks.map((b) => [cellKey(b.cell), b]));
const b = (x: number, kind: Block['kind'], hp: number): Block => ({ cell: [x, 0, 0], kind, hp });

describe('blockDelta: only the cells that changed', () => {
  it('a placed, a broken, a hit and a replaced block', () => {
    const prev = grid(b(0, 'stone', 4), b(1, 'stone', 4), b(2, 'dirt', 1), b(3, 'dirt', 1));
    const next = grid(b(0, 'stone', 4), b(1, 'stone', 3), b(3, 'stone', 4), b(4, 'dirt', 1));
    expect(blockDelta(prev, next)).toEqual({ gone: [b(2, 'dirt', 1), b(3, 'dirt', 1)], added: [b(3, 'stone', 4), b(4, 'dirt', 1)], hit: [b(1, 'stone', 3)] });
  });
  it('nothing for the same grid', () => expect(blockDelta(grid(b(0, 'stone', 4)), grid(b(0, 'stone', 4)))).toEqual({ gone: [], added: [], hit: [] }));
});

describe('stageOf: one look per durability step (US1-3)', () => {
  it('stone 4 → 0, 3 → 1, 2 → 2, 1 → 3', () => expect([4, 3, 2, 1].map((hp) => stageOf(hp, TUNING.block.hp.stone, LOOKS.blocks.stone.stages))).toEqual([0, 1, 2, 3]));
  it('dirt has one look', () => expect(stageOf(1, TUNING.block.hp.dirt, LOOKS.blocks.dirt.stages)).toBe(0));
});

describe('LOOKS.blocks', () => {
  it('has every block kind and one stage per durability step at most', () => {
    expect(Object.keys(LOOKS.blocks).sort()).toEqual([...BLOCK_KINDS].sort());
    for (const k of BLOCK_KINDS) expect(LOOKS.blocks[k].stages).toBeLessThanOrEqual(TUNING.block.hp[k]);
  });
  it('every kind and stage has its own atlas tile, inside an atlas of at most 512²', () => {
    const tiles = BLOCK_KINDS.flatMap((k) => Array.from({ length: LOOKS.blocks[k].stages }, (_, s) => tileOf(k, s)));
    expect(new Set(tiles).size).toBe(tiles.length);
    expect(Math.max(...tiles)).toBeLessThan(ATLAS.cols * ATLAS.cols);
    expect(ATLAS.cols * ATLAS.tile).toBeLessThanOrEqual(BUDGET.textures.uncompressedAtlas);
  });
});

describe('blockGeometry', () => {
  it.each(BLOCK_KINDS)('%s: at most 30 triangles (2,000 blocks in 60k) and exactly the 1 m cell', (k) => {
    const g = blockGeometry(LOOKS.blocks[k].shape);
    expect(g.index!.count / 3).toBeLessThanOrEqual(BUDGET.arenaTris.filledBlockTris / BUDGET.arenaTris.filledBlocks);
    g.computeBoundingBox();
    expect([...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()]).toEqual([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
  });
  it('the kinds differ in shape, not only colour (US1-2)', () => {
    const [a, c] = BLOCK_KINDS.map((k) => [...blockGeometry(LOOKS.blocks[k].shape).getAttribute('position').array].join());
    expect(a).not.toBe(c);
  });
});

describe('atlas', () => {
  const px = atlasPixels();
  const tileLuma = (t: number) => {
    let sum = 0;
    const [tx, ty] = [t % ATLAS.cols, Math.floor(t / ATLAS.cols)];
    for (let y = 0; y < ATLAS.tile; y++)
      for (let x = 0; x < ATLAS.tile; x++) {
        const i = ((ty * ATLAS.tile + y) * ATLAS.cols * ATLAS.tile + tx * ATLAS.tile + x) * 4;
        sum += 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
      }
    return sum / ATLAS.tile ** 2;
  };
  it('is the same every time (seeded, FR-003)', () => expect(atlasPixels()).toEqual(px));
  it('dirt and stone differ in brightness, readable without colour (US1-2)', () => {
    expect(Math.abs(tileLuma(tileOf('dirt', 0)) - tileLuma(tileOf('stone', 0)))).toBeGreaterThan(25);
  });
  it('each crack stage of stone is darker than the one before (US1-3)', () => {
    const l = [0, 1, 2, 3].map((s) => tileLuma(tileOf('stone', s)));
    for (let s = 1; s < l.length; s++) expect(l[s]).toBeLessThan(l[s - 1]!);
  });
});

// R3 "바뀐 칸만": one change writes and uploads one or two instances, not the whole buffer.
describe('updateBlocks', () => {
  const centre = (c: number[]) => [c[0]!, c[1]!, c[2]!] as [number, number, number];
  const at = (p: ReturnType<typeof blockMeshes>['stone'], i: number) => new Vector3().setFromMatrixPosition(new Matrix4().fromArray(p.mesh.instanceMatrix.array, i * 16)).x;
  const tile = (p: ReturnType<typeof blockMeshes>['stone'], i: number) => p.mesh.geometry.getAttribute('aTile').getX(i);
  it('places, hits and breaks, moving the last instance into a freed slot', () => {
    const parts = blockMeshes(10);
    const g1 = grid(b(0, 'stone', 4), b(1, 'stone', 4), b(2, 'stone', 4));
    updateBlocks(parts, new Map(), g1, centre);
    expect([parts.stone.mesh.count, parts.dirt.mesh.count]).toEqual([3, 0]);

    const g2 = grid(b(0, 'stone', 4), b(1, 'stone', 3), b(2, 'stone', 4));
    updateBlocks(parts, g1, g2, centre);
    expect(parts.stone.mesh.instanceMatrix.updateRanges).toEqual([{ start: 16, count: 16 }]);
    expect(tile(parts.stone, 1)).toBe(tileOf('stone', 1));

    parts.stone.mesh.instanceMatrix.clearUpdateRanges(); // what three does after it uploads the ranges on a render
    const g3 = grid(b(1, 'stone', 3), b(2, 'stone', 4), b(5, 'dirt', 1));
    updateBlocks(parts, g2, g3, centre);
    expect(parts.stone.cells).toEqual(['2,0,0', '1,0,0']);
    expect([at(parts.stone, 0), at(parts.stone, 1), parts.stone.mesh.count]).toEqual([2, 1, 2]);
    expect(parts.stone.mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 16 }]);
    expect([parts.dirt.mesh.count, at(parts.dirt, 0), tile(parts.dirt, 0)]).toEqual([1, 5, tileOf('dirt', 0)]);
  });

  it('the first fill uploads the whole buffer; two changes before a render both reach the GPU (PR #124 review)', () => {
    const parts = blockMeshes(10);
    const g1 = grid(b(0, 'stone', 4), b(1, 'stone', 4), b(2, 'stone', 4));
    updateBlocks(parts, new Map(), g1, centre);
    expect(parts.stone.mesh.instanceMatrix.updateRanges).toEqual([]);
    const g2 = grid(b(0, 'stone', 3), b(1, 'stone', 4), b(2, 'stone', 4));
    updateBlocks(parts, g1, g2, centre);
    updateBlocks(parts, g2, grid(b(0, 'stone', 3), b(1, 'stone', 4), b(2, 'stone', 3)), centre);
    expect(parts.stone.mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 16 }, { start: 32, count: 16 }]);
    expect((parts.stone.mesh.geometry.getAttribute('aTile') as BufferAttribute).updateRanges).toEqual([{ start: 0, count: 1 }, { start: 2, count: 1 }]);
  });
});
