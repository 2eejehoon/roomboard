import { expect } from '@playwright/test';
import { THEME_IDS, THEMES } from '../../src/core/themes.ts';
import { LOOKS } from '../../src/client/brawl/looks.ts';
import { BUDGET } from '../bench/perf-scene/budget.ts';
import { probe, sample, type Stats } from '../bench/perf-scene/probe.ts';
import { enter, move, newPage, state, test, themeRoom } from './helpers.ts';

// 007 FR-015, research R7: the scene budget's GPU-independent rows on every PR. Draw calls, triangles and texture memory do not
// depend on the GPU, so software WebGL gives the real numbers (frame times stay in tests/bench/perf-scene and ?perf).
// Rows not enforced yet: the room view's shadow draws (≤ 40 and ≤ main; the library's bookshelf model is split into many meshes:
// 46 on 2026-11-30) wait for the new interiors (tasks T043), and the block triangle rows for the block work (T011).
// That the sun's shadow covers where I am (FR-013) is a unit test of the shadow box (tests/client/map-shadow.test.ts).
test.skip(({ isMobile }) => !isMobile, 'the budget is set on a phone (1024² shadow map); the mobile project runs it');

const KINDS = Object.keys(LOOKS.blocks).length;
// My own avatar, the character share (005's budget): its draws are not the map's. Today's model draws 2.
const AVATAR_DRAWS = 2;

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
    check(`${themeId} arena`, 'shadow draws over main', arena.shadowDraws, arena.mainDraws);
    check(`${themeId} arena`, 'shadow triangles over main', arena.shadowTris, arena.mainTris);
    check(`${themeId} arena`, 'texture MB', arena.textureMB, BUDGET.textures.gpuMB);
    await page.context().close();
  }
  console.log(`007 scene budget ${JSON.stringify(views)}`);
  expect(over, 'views over the 007 scene budget').toEqual([]);
});
