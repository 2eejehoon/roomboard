import { expect, type Page } from '@playwright/test';
import { THEME_IDS, THEMES, type Vec3 } from '../../src/core/themes.ts';
import { ko } from '../../src/client/i18n/ko.ts';
import { TUNING } from '../../src/core/brawl/tuning.ts';
import { cellOf, makeArena } from '../../src/core/brawl/arena.ts';
import { ciede2000, lab, luminance, toLinear, type RGB } from '../core/colour.ts';
import { brightness, enter, move, newPage, shot, state, test, themeRoom, withoutWebGL } from './helpers.ts';

const ARENA = makeArena(TUNING);

// 003 contracts/visual-baseline.md: baseline screens in test-results/visual/ for the operator, plus the checks a machine can make.
// No pixel comparison: software WebGL renders differ from machine to machine (research R6).

// The 3D scene has loaded: the progress line is gone. Then a moment for the first frames with every model.
async function scene3d(page: Page) {
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '%' })).toHaveCount(0, { timeout: 60_000 });
  await page.waitForTimeout(2000);
}

test('brightness() reads what is on screen', async ({ browser }) => {
  const page = await newPage(browser);
  await page.setContent('<body style="margin:0"><div style="height:50vh;background:#000"></div><div style="height:50vh;background:#fff"></div></body>');
  const black = await brightness(page, [0, 0.1, 1, 0.3]);
  const white = await brightness(page, [0, 0.6, 1, 0.3], [255, 255, 255]);
  expect([black.mean, black.same, white.mean, white.same].map(Math.round)).toEqual([0, 1, 255, 1]);
});

// US1: the seed room is the first theme; the others are created (the create limit allows 3 a minute, shared with other specs).
for (const themeId of THEME_IDS) {
  test(`room3d-${themeId}: a finished place, not a dark avatar on a plain board`, async ({ browser, isMobile }) => {
    test.setTimeout(120_000);
    const page = await newPage(browser);
    // This device key gets char-01 (src/core/identity.ts avatarFor): skin, a blue shirt, brown hair and trousers, nothing near black.
    await page.addInitScript(() => localStorage.setItem('rb.deviceKey', '00000000-0000-4000-8000-000000000013'));
    const path = `/rooms/${await themeRoom(page, themeId)}`;
    await enter(page, path);
    await scene3d(page);
    await shot(page, `room3d-${themeId}`, isMobile);
    // FR-001: past the floor there is a wall or sky, not the plain 001 background colour #d9cbb8.
    const top = await brightness(page, [0, 0.15, 1, 0.12], [0xd9, 0xcb, 0xb8]);
    expect.soft(top.same, 'share of the plain 001 background in the band above the floor').toBeLessThan(0.2);
    // SC-002: my avatar's head (hair, face, eyes) in the middle of the view is not a black patch: its mean brightness is at least
    // half the view's (001 skin 0.013, research R4).
    const head = await brightness(page, isMobile ? [0.42, 0.46, 0.16, 0.1] : [0.46, 0.45, 0.08, 0.13]);
    const view = await brightness(page, [0, 0, 1, 1]);
    console.log(`SC-002 ${themeId} ${isMobile ? 'phone' : 'desktop'}: head ${Math.round(head.mean)}, view ${Math.round(view.mean)}`);
    expect.soft(head.mean / view.mean, "my avatar's head brightness over the view's").toBeGreaterThanOrEqual(0.5);
    await sc006(page, isMobile, `${themeId} spawn`);

    // 007 US1-1 (SC-001, FR-011): in the arena, past the plate there is the theme's arena sky, not the room's plain sky colour.
    const e = THEMES[themeId].arenaEntrance;
    await move(page, [e[0] + 0.5, 0, e[2] + 0.5]);
    await expect.poll(async () => (await state(page)).you!.p[0], { timeout: 15_000 }).toBeGreaterThan(20);
    await page.waitForTimeout(2000);
    await shot(page, `arena-${themeId}`, isMobile);
    const { sky, arena } = THEMES[themeId].look;
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const band = [0, 0.25, 1, 0.12] as [number, number, number, number];
    expect.soft((await brightness(page, band, rgb(sky))).same, "share of the room's plain sky colour above the arena plate").toBeLessThan(0.2);
    expect.soft((await brightness(page, band, rgb(arena.horizon))).same, 'share of one plain horizon colour above the arena plate').toBeLessThan(0.5);
    await sc006(page, isMobile, `${themeId} arena`);
  });
}

// 007 SC-006 (FR-012a, research R6): my avatar's body keeps its own colours. The same view drawn again with every real-time light
// white at the same intensity (dev hook): the body's mean colour within CIEDE2000 10, blown pixels (a channel ≥ 250) that only
// the theme light makes ≤ 2% of the body, and the body against the floor beside it at least 1.5:1 in brightness.
async function sc006(page: Page, isMobile: boolean, view: string) {
  const body: Box = isMobile ? [0.47, 0.575, 0.06, 0.04] : [0.485, 0.585, 0.03, 0.05]; // the middle of the shirt
  // Floor just beside me, above the phone's arena buttons and short of the furniture at the sides.
  const floor: Box[] = isMobile ? [[0.25, 0.5, 0.12, 0.04], [0.63, 0.5, 0.12, 0.04]] : [[0.38, 0.5, 0.06, 0.05], [0.56, 0.5, 0.06, 0.05]];
  const white = (on: boolean) => page.evaluate((on) => (window as unknown as { __roomboard: { whiteLights(on: boolean): void } }).__roomboard.whiteLights(on), on);
  const lit = await brightness(page, body);
  const ground = await Promise.all(floor.map((b) => brightness(page, b)));
  await white(true);
  await page.waitForTimeout(500);
  const plain = await brightness(page, body);
  await white(false);
  await page.waitForTimeout(500);
  // The theme reading before and after the white one, averaged: the idle animation moves the body between shots.
  const after = await brightness(page, body);
  lit.rgb = lit.rgb.map((v, i) => (v + after.rgb[i]!) / 2);
  const linear = (c: number[]) => c.map((v) => toLinear(v / 255)) as RGB;
  const dE = ciede2000(lab(linear(lit.rgb)), lab(linear(plain.rgb)));
  const y = (c: number[]) => luminance(linear(c));
  const floorY = (y(ground[0]!.rgb) + y(ground[1]!.rgb)) / 2;
  const contrast = (Math.max(y(lit.rgb), floorY) + 0.05) / (Math.min(y(lit.rgb), floorY) + 0.05);
  console.log(`SC-006 ${view} ${isMobile ? 'phone' : 'desktop'}: dE ${dE.toFixed(1)}, blown ${lit.blown.toFixed(3)} (white ${plain.blown.toFixed(3)}), contrast ${contrast.toFixed(2)}`);
  expect.soft(dE, `${view}: body colour difference from white light`).toBeLessThanOrEqual(10);
  expect.soft(lit.blown - plain.blown, `${view}: share of body pixels blown only in the theme light`).toBeLessThanOrEqual(0.02);
  expect.soft(contrast, `${view}: body against floor brightness contrast`).toBeGreaterThanOrEqual(1.5);
}
type Box = [number, number, number, number];

// 007 US1-2·3 (SC-001, SC-005 operator material): every block kind and durability stage side by side in the first theme's arena,
// in colour and in grey, where they must still be told apart by pattern and brightness. The blocks are this screen's only (test hook).
test('blocks: every kind and stage, in colour and in grey', async ({ browser, isMobile }) => {
  test.setTimeout(120_000);
  const page = await newPage(browser);
  await enter(page);
  await scene3d(page);
  const e = THEMES[THEME_IDS[0]].arenaEntrance;
  await move(page, [e[0] + 0.5, 0, e[2] + 0.5]);
  await expect.poll(async () => (await state(page)).you!.p[0], { timeout: 15_000 }).toBeGreaterThan(20);
  // I start on start cell [4, 1, 4] and the camera looks toward -z from behind me: the row on the arena's far row (z 0), one cell
  // up, shows above my avatar's head and stays over the plate (PR #129 review: z − 6 was outside the arena).
  const [x] = cellOf(ARENA, (await state(page)).you!.p as Vec3);
  const row: [number[], string, number][] = [['dirt', 1], ...[4, 3, 2, 1].map((hp) => ['stone', hp])].map(([kind, hp], i) => [
    [x - 2 + i, 2, 0],
    kind as string,
    hp as number,
  ]);
  await page.evaluate((row) => {
    const hooks = (window as unknown as { __roomboard: { block(c: number[], k: string, hp: number): void } }).__roomboard;
    for (const [cell, kind, hp] of row) hooks.block(cell, kind, hp);
  }, row);
  await page.waitForTimeout(2000);
  await shot(page, 'blocks', isMobile);
  await page.locator('canvas').evaluate((c) => (c.style.filter = 'grayscale(1)'));
  await shot(page, 'blocks-grey', isMobile);
});

// US2 (SC-003, SC-005): what a screen fails, as readable lines. Text contrast is WCAG's (4.5:1, 3:1 for large text) against the
// backgrounds up the tree, translucent ones blended over what is below them (white at the root); on a phone every control is at least 44×44 px; nothing scrolls sideways.
function audit(page: Page, isMobile: boolean) {
  return page.evaluate((isMobile) => {
    const fails: string[] = [];
    const rgba = (c: string) => {
      const [r = 0, g = 0, b = 0, a = 1] = (c.match(/[\d.]+/g) ?? []).map(Number);
      return [r, g, b, a];
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 20)}"`;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
      const s = getComputedStyle(el);
      const layers: number[][] = [];
      for (let a: Element | null = el; a && layers.at(-1)?.[3] !== 1; a = a.parentElement) {
        const c = rgba(getComputedStyle(a).backgroundColor);
        if (c[3]! > 0) layers.push(c);
      }
      const bg = layers.reduceRight((under, [r, g, b, a]) => [0, 1, 2].map((i) => [r!, g!, b!][i]! * a! + under[i]! * (1 - a!)), [255, 255, 255]);
      const [l1, l2] = [lum(rgba(s.color)), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1! + 0.05) / (l2! + 0.05);
      const size = parseFloat(s.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) fails.push(`contrast ${ratio.toFixed(2)} ${name(el)}`);
    }
    if (isMobile)
      for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=tab]')) {
        // The tap lands on the nearest box that handles clicks (a field's frame, a radio's card) when the control sits inside one.
        let box: Element = el;
        for (let a = el.parentElement, i = 0; a && i < 3; a = a.parentElement, i++) if ((a as HTMLElement).onclick) box = a;
        const r = box.getBoundingClientRect();
        if (r.width <= 1 && r.height <= 1) continue; // visually hidden, for screen readers only
        if (visible(el) && (r.width < 44 || r.height < 44)) fails.push(`target ${Math.round(r.width)}×${Math.round(r.height)} ${name(el)}`);
      }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) fails.push('scrolls sideways');
    return fails;
  }, isMobile);
}

test('list: rooms as cards, readable and easy to tap', async ({ browser, isMobile }) => {
  const page = await newPage(browser);
  await page.goto('/');
  await expect(page.locator('main a[href^="/rooms/"]').first()).toBeVisible();
  // FR-007: every room shows its theme as a picture.
  const rooms = page.getByRole('listitem');
  await expect(rooms.first().locator('img[src^="/assets/previews/"]')).toBeVisible();
  expect(await rooms.locator('img[src^="/assets/previews/"]').count()).toBe(await rooms.count());
  await shot(page, 'list', isMobile);
  expect(await audit(page, isMobile)).toEqual([]);
});

test('create: the form, readable and easy to tap', async ({ browser, isMobile }) => {
  const page = await newPage(browser);
  await page.goto('/new');
  await expect(page.getByRole('radio').first()).toBeVisible();
  await shot(page, 'create', isMobile);
  expect(await audit(page, isMobile)).toEqual([]);
});

test('room2d: the 2D room, readable and easy to tap', async ({ browser, isMobile }) => {
  const page = await withoutWebGL(await newPage(browser));
  await enter(page);
  await shot(page, 'room2d', isMobile);
  expect(await audit(page, isMobile)).toEqual([]);
});

test('admin: the report list, readable and easy to tap', async ({ browser, isMobile }) => {
  const page = await newPage(browser);
  const report = { id: 1, targetType: 'room', roomId: 'seedroom01', roomTitle: '시드 방', messageId: null, messageSnapshot: null, reason: 'spam', status: 'open', createdAt: 1_700_000_000_000, reportCount: 1 };
  await page.route('**/api/admin/reports?*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [report], nextCursor: null }) }));
  await page.goto('/admin');
  await page.getByLabel(ko['admin.token']).fill('mock-token');
  await page.getByRole('button', { name: ko['admin.enter'] }).click();
  await expect(page.getByRole('tabpanel').getByRole('listitem')).toHaveCount(1);
  await shot(page, 'admin', isMobile);
  expect(await audit(page, isMobile)).toEqual([]);
});

// FR-006: over the 3D scene the header and the chat sit on their own light surface (the indoor sky is dark), and on a phone
// they cover at most half the screen.
test('room3d overlays: readable over the scene, at most half of a phone screen', async ({ browser, isMobile }) => {
  test.setTimeout(90_000);
  const page = await newPage(browser);
  await enter(page);
  await scene3d(page);
  const header = page.locator('header').first();
  const chat = page.locator('details').filter({ has: page.getByText(ko['chat.heading']) });
  for (const [name, el] of [['header', header], ['chat', chat]] as const) {
    const alpha = await el.evaluate((e) => Number(getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1));
    expect(alpha, `${name} background opacity`).toBeGreaterThanOrEqual(0.8);
  }
  if (isMobile) {
    const covered = (await header.boundingBox())!.height + (await chat.boundingBox())!.height;
    expect(covered, 'header and chat height').toBeLessThanOrEqual(page.viewportSize()!.height / 2);
  }
  expect((await audit(page, isMobile)).filter((f) => f.startsWith('contrast'))).toEqual([]);
});

// US3 (FR-009): the states have designed screens. The 3D progress sits on its own surface like the header (the scene behind it
// can be any colour); an empty board points to creating a room; a deleted room points back to the board.
test('room3d-loading: progress on its own surface while the models load', async ({ browser, isMobile }) => {
  const page = await newPage(browser);
  await page.route(/\/assets\/(models|characters)\//, () => {}); // held: the scene never finishes loading
  await page.goto('/rooms/seedroom01');
  const progress = page.getByRole('status').filter({ hasText: '%' });
  await expect(progress).toBeVisible({ timeout: 30_000 });
  await shot(page, 'room3d-loading', isMobile);
  expect(await progress.evaluate((e) => Number(getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1)), 'progress background opacity').toBeGreaterThanOrEqual(0.8);
  expect((await audit(page, isMobile)).filter((f) => f.startsWith('contrast'))).toEqual([]);
});

test('list-empty: an empty board points to creating a room', async ({ browser, isMobile }) => {
  const page = await newPage(browser);
  await page.route('**/api/rooms', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [], nextCursor: null }) }));
  await page.goto('/');
  await expect(page.getByRole('link', { name: ko['board.createFirst'] })).toBeVisible();
  await shot(page, 'list-empty', isMobile);
  expect(await audit(page, isMobile)).toEqual([]);
});

test('gone: a deleted room points back to the board', async ({ browser, isMobile }) => {
  const page = await newPage(browser);
  await page.route('**/api/rooms/gonegone01', (r) => r.fulfill({ status: 410, contentType: 'application/json', body: JSON.stringify({ code: 'gone' }) }));
  await page.goto('/rooms/gonegone01');
  await expect(page.getByText(ko['room.gone'])).toBeVisible();
  await expect(page.getByRole('button', { name: ko['room.toBoard'] })).toBeVisible();
  await shot(page, 'gone', isMobile);
  expect(await audit(page, isMobile)).toEqual([]);
});
