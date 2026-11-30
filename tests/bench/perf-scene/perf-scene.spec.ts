import { expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { THEME_IDS, THEMES, type ThemeId } from '../../../src/core/themes.ts';
import { createRoom, enter, move, newPage, state, test } from '../../e2e/helpers.ts';
import { probe, sample, type Stats } from './probe.ts';

// 007 research R1: what each fixed view costs the GPU, counted from the page's own WebGL calls (no app hook, so a production
// build measures the same way): draw calls and triangles per frame, split into the main pass (default framebuffer) and the
// shadow pass (any other framebuffer), and texture memory uploaded. These do not depend on the GPU, so software WebGL gives the
// real numbers. Frame times under software WebGL do not judge a phone; they are recorded to compare against this run's baseline.
// Views: each theme's spawn view and the arena start view; then the cafe arena with 19 clients standing, then placing and breaking blocks.
// Hook moves 0.5 m apart, under the 8 m/s check (as perf-brawl).
async function walk(page: Page, to: number[]) {
  const from = (await state(page)).you!.p;
  const n = Math.ceil(Math.hypot(to[0]! - from[0]!, to[2]! - from[2]!) / 0.5);
  for (let i = 1; i <= n; i++) {
    await move(page, from.map((v, k) => v + ((to[k]! - v) * i) / n));
    await page.waitForTimeout(100);
  }
}

let fakes: ChildProcess | undefined;
test.afterEach(() => void fakes?.kill());

test('007 R1: scene cost per view', async ({ browser }, info) => {
  test.setTimeout(900_000);
  const rows: Record<string, Stats> = {};
  for (const themeId of THEME_IDS as readonly ThemeId[]) {
    const page = await newPage(browser);
    await page.addInitScript(probe);
    const roomId = await createRoom(page, `007 R1 ${themeId}`, 'owner-pass', themeId);
    await enter(page, `/rooms/${roomId}`);
    await expect(page.locator('canvas')).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000); // models in, camera settled
    rows[`${themeId} spawn`] = await sample(page);

    const e = THEMES[themeId].arenaEntrance;
    // One hook move, as perf-brawl: the spawn sample's 7 s since joining covers the 8 m/s check for any theme's distance.
    await move(page, [e[0] + 0.5, 0, e[2] + 0.5]);
    await expect.poll(async () => (await state(page)).you!.p[0], { timeout: 15_000 }).toBeGreaterThan(20);
    await page.waitForTimeout(2000);
    rows[`${themeId} arena`] = await sample(page);

    if (themeId === 'cafe') {
      // Out of the fake clients' grid (x 26~38, z 4~13). First 19 standing (rate 0.01/s: no block in the window), the control
      // for drawing 19 avatars; then 19 each changing a block 4 times a second: the difference is the arena rebuild.
      await walk(page, [40.5, 1, 20.5]);
      const base = new URL(page.url()).origin;
      for (const [name, rate] of [['cafe arena, 19 standing', '0.01'], ['cafe arena, 19 building', '4']] as const) {
        // 17 s: real.mjs measures from 3 s after its clients joined, so its summary covers this page's 10 s sample (6 s in).
        fakes = spawn('node', ['tests/bench/brawl-load/real.mjs', base, roomId, '19', '17', rate], { env: { ...process.env, SPREAD: '1', BUILD: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        fakes.stdout!.on('data', (d: Buffer) => (out += d));
        const exited = new Promise((r) => fakes!.once('exit', r));
        await expect.poll(async () => (await state(page)).peers.length, { timeout: 30_000 }).toBe(19);
        await page.waitForTimeout(6000); // their walk to the grid and warmup
        rows[name] = await sample(page, 10_000);
        await exited;
        // The block changes each client received a second: 19 × 4 when every place and break lands.
        console.log(`${name}: real.mjs ${out.trim()}`);
        // The standing control always exits 1 (no blocks), so the rate, not the exit code, proves the building row built: a refused
        // block message would make it equal the control.
        if (rate === '4') expect(JSON.parse(out.trim().split('\n').at(-1)!).blockChangesPerClientPerSec).toBeGreaterThanOrEqual(19 * 2);
        await expect.poll(async () => (await state(page)).peers.length, { timeout: 30_000 }).toBe(0);
      }
    }
    await page.context().close();
  }
  console.table(rows);
  console.log(`007 R1 ${info.project.name} ${JSON.stringify(rows)}`);
  expect(Object.values(rows).every((r) => r.mainDraws > 0)).toBe(true);
});
