import { expect } from '@playwright/test';
import { THEME_IDS, THEMES } from '../../src/core/themes.ts';
import { LOOKS } from '../../src/client/brawl/looks.ts';
import { makeArena } from '../../src/core/brawl/arena.ts';
import { TUNING } from '../../src/core/brawl/tuning.ts';
import { blockGeometry } from '../../src/client/room/room3d/map/blocks.ts';
import { BUDGET } from '../bench/perf-scene/budget.ts';
import { probe, sample, type Stats } from '../bench/perf-scene/probe.ts';
import { enter, move, newPage, state, test, themeRoom } from './helpers.ts';
import type { Page } from '@playwright/test';

// 007 FR-015, research R7: the scene budget's GPU-independent rows on every PR. Draw calls, triangles and texture memory do not
// depend on the GPU, so software WebGL gives the real numbers (frame times stay in tests/bench/perf-scene and ?perf).
// Rows not enforced yet: the room view's shadow draws (≤ 40 and ≤ main; the library's bookshelf model is split into many meshes:
// 46 on 2026-11-30) wait for the new interiors (tasks T043).
// That the sun's shadow covers where I am (FR-013) is a unit test of the shadow box (tests/client/map-shadow.test.ts).
test.skip(({ isMobile }) => !isMobile, 'the budget is set on a phone (1024² shadow map); the mobile project runs it');

const KINDS = Object.keys(LOOKS.blocks).length;
const BASE = makeArena(TUNING).defaultBlocks.length; // the default arena's floor
// My own avatar, the character share (005's budget): its draws are not the map's. Today's model draws 2.
const AVATAR_DRAWS = 2;
// The default floor is stone (makeArena): its triangles are the blocks' share of the arena view.
const FLOOR_TRIS = BASE * (blockGeometry(LOOKS.blocks.stone.shape).index!.count / 3);

test('007 scene budget per view', async ({ browser }) => {
  test.setTimeout(240_000);
  const over: string[] = [];
  const check = (view: string, item: string, value: number, limit: number) => value > limit && over.push(`${view} ${item} ${value} > ${limit}`);
  const views: Record<string, Stats> = {};
  for (const themeId of THEME_IDS) {
    const page = await newPage(browser);
    await page.addInitScript(probe);
    await enter(page, `/rooms/${await themeRoom(page, themeId)}?perf`);
    await expect(page.getByRole('status').filter({ hasText: '%' })).toHaveCount(0, { timeout: 60_000 });
    await page.waitForTimeout(2000); // models in, camera settled
    const room = (views[`${themeId} spawn`] = await sample(page, 2000));
    // FR-016: ?perf shows the device's own frame times and counts (a DOM line, nothing the GPU counts above).
    await expect(page.locator('#perf')).toHaveText(/p95 \d+ms · 드로우 \d+/);
    check(`${themeId} spawn`, 'main draws', room.mainDraws, BUDGET.room.mainDraws);
    check(`${themeId} spawn`, 'main triangles', room.mainTris, BUDGET.roomTris.mainTris);
    check(`${themeId} spawn`, 'shadow triangles', room.shadowTris, BUDGET.roomTris.shadowTris);
    check(`${themeId} spawn`, 'texture MB', room.textureMB, BUDGET.textures.gpuMB);

    const e = THEMES[themeId].arenaEntrance;
    await move(page, [e[0] + 0.5, 0, e[2] + 0.5]);
    await expect.poll(async () => (await state(page)).you!.p[0], { timeout: 15_000 }).toBeGreaterThan(20);
    await page.waitForTimeout(2000);
    const arena = (views[`${themeId} arena`] = await sample(page, 2000));
    // In the arena the room draws nothing (its shadows included): blocks ≤ one draw a kind, island and sky ≤ 15, plus my avatar.
    check(`${themeId} arena`, 'main draws', arena.mainDraws, KINDS + BUDGET.arena.islandDraws + AVATAR_DRAWS);
    // Island and sky ≤ 15k (FR-010·011): what is not the floor's blocks; my avatar stays in it, so this is stricter than the row.
    check(`${themeId} arena`, 'island, sky (and my avatar) triangles', arena.mainTris - FLOOR_TRIS, BUDGET.arenaTris.islandTris);
    check(`${themeId} arena`, 'shadow draws over main', arena.shadowDraws, arena.mainDraws);
    check(`${themeId} arena`, 'shadow triangles over main', arena.shadowTris, arena.mainTris);
    check(`${themeId} arena`, 'texture MB', arena.textureMB, BUDGET.textures.gpuMB);
    if (themeId === THEME_IDS[0]) await blockRows(page, arena, check, views);
    await page.context().close();
  }
  console.log(`007 scene budget ${JSON.stringify(views)}`);
  expect(over, 'views over the 007 scene budget').toEqual([]);
});

type Block = (cell: number[], kind: 'dirt' | 'stone' | null, hp: number) => void;
const block = (page: Page, cells: number[][], kind: 'dirt' | 'stone' | null = 'dirt') =>
  page.evaluate(([cells, kind]) => {
    for (const c of cells as number[][]) (window as unknown as { __roomboard: { block: Block } }).__roomboard.block(c, kind as 'dirt', 1);
  }, [cells, kind] as const);

// FR-007~009, research R3, on the first theme's arena (blocks look the same in every theme): one block change uploads only
// its instance; 2,000 blocks stay in one draw a kind and 30 triangles a block. The changes are this screen's only (test hook).
async function blockRows(page: Page, arena: Stats, check: (v: string, i: string, value: number, limit: number) => void, views: Record<string, Stats>) {
  const changing = sample(page, 1500);
  await page.waitForTimeout(500);
  await block(page, [[12, 5, 12]]);
  const one = (views['one block change'] = await changing);
  check('one block change', 'uploaded bytes', one.uploadBytes, BUDGET.blockChange.uploadKB * 1024);

  // Up to 2,000 blocks, above everyone's heads so no body is pushed out of the arena.
  const { filledBlocks, filledBlockTris } = BUDGET.arenaTris;
  const cells: number[][] = [];
  for (let y = 5; cells.length < filledBlocks - BASE; y++) for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) cells.push([x, y, z]);
  await block(page, cells.slice(0, filledBlocks - BASE));
  await page.waitForTimeout(1000);
  const full = (views[`${filledBlocks} blocks`] = await sample(page, 2000));
  check(`${filledBlocks} blocks`, 'main draws', full.mainDraws, KINDS + BUDGET.arena.islandDraws + AVATAR_DRAWS);
  check(`${filledBlocks} blocks`, 'triangles a block', Math.round((full.mainTris - arena.mainTris) / (filledBlocks - BASE)), filledBlockTris / filledBlocks);
  check(`${filledBlocks} blocks`, 'shadow draws over main', full.shadowDraws, full.mainDraws);
}
