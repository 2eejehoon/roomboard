// 006 T017 (US1 scenarios 1~4, FR-001·004): direction + four buttons pick the same move on a PC (keys), a phone (touch buttons
// pushed up or down) and the 2D screen (the skill direction button). The move is the server's swing.move, read from the
// attacker's room socket frames.
import { expect, type Page } from '@playwright/test';
import { ko } from '../../src/client/i18n/ko.ts';
import { enter, move, newPage, state, test, withoutWebGL } from './helpers.ts';

type Swing = { peerId: string; move: string; at: number; readyAt: number; hits: { peerId: string; launch: { v: number[] } }[] };
const swingsOf = (page: Page) => {
  const got: Swing[] = [];
  page.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.startsWith('{"t":"swing"')) got.push(JSON.parse(payload));
    }),
  );
  return got;
};

// One input → my next swing. Waits out readyAt and the chain window (jabChainMs) so the next input starts a new chain.
async function swingOf(page: Page, list: Swing[], me: string, input: () => Promise<unknown>) {
  const mine = () => list.filter((s) => s.peerId === me);
  const n = mine().length;
  await input();
  await expect.poll(() => mine().length, { timeout: 5000 }).toBe(n + 1);
  const s = mine().at(-1)!;
  await page.waitForTimeout(s.readyAt - s.at + 500);
  return s;
}

async function intoArena(a: Page, b: Page) {
  await a.waitForTimeout(1500); // stay under 8 m/s from the spawn
  await move(a, [5.5, 0, 2.5]);
  await b.getByRole('button', { name: ko['brawl.enter'] }).click();
  for (const page of [a, b]) await expect.poll(async () => (await state(page)).you!.p[0]).toBeGreaterThan(20);
  await a.waitForTimeout(3000);
}

test('006 US1: a 3D player (keys on a PC, pushed touch buttons on a phone) and a 2D player pick the same moves', async ({ browser, isMobile }) => {
  test.setTimeout(180_000);
  const a = await newPage(browser);
  const b = await withoutWebGL(await newPage(browser));
  const seenA = swingsOf(a);
  const seenB = swingsOf(b);
  const me = await enter(a);
  const them = await enter(b);
  await intoArena(a, b);

  // a stands in the middle; b a metre in front of a's facing (a 3D body keeps the yaw it had, the hook only moves it).
  await move(a, [32.5, 1, 12.5]);
  await expect.poll(async () => (await state(a)).you!.p).toEqual([32.5, 1, 12.5]);
  await a.waitForTimeout(500);
  const r = await a.evaluate(() => (window as unknown as { __roomboard: { state(): { you: { r: number } } } }).__roomboard.state().you.r);
  // b waits out of reach (3 m) so the jab and low kick do not push it away; it steps in for the launcher.
  const ahead = (m: number) => [32.5 + m * Math.sin(r), 1, 12.5 + m * Math.cos(r)];
  await move(b, ahead(3), r + Math.PI);

  const box = async (label: string) => {
    const b = (await a.getByText(label, { exact: true }).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2] as const;
  };
  // Touch: press a button, push it by 40 px (over half of its 56 px) up or down at once (the push counts within 0.1 s), let go.
  const touch = async (label: string, dy = 0) => {
    const [x, y] = await box(label);
    await a.mouse.move(x, y);
    await a.mouse.down();
    if (dy) await a.mouse.move(x, y + dy);
    await a.mouse.up();
  };
  const key = async (k: string, held?: string) => {
    if (held) await a.keyboard.down(held);
    await a.keyboard.press(k, { delay: 100 });
    if (held) await a.keyboard.up(held);
  };
  const by3d = (input: () => Promise<unknown>) => swingOf(a, seenA, me.peerId, input);

  // Scenario 1 (and 4 on the phone): jab, down + jab. The first jab also waits for the 3D body: the canvas shows before the
  // models and physics load, and keys do nothing until then (CI is slow to load software-rendered 3D).
  await expect(async () => expect((await by3d(() => (isMobile ? touch(ko['brawl.jab']) : key('KeyJ')))).move).toBe('jab1')).toPass({ timeout: 60_000 });
  expect((await by3d(() => (isMobile ? touch(ko['brawl.jab'], 40) : key('KeyJ', 'KeyC')))).move).toBe('lowKick');
  // Scenario 2: up + smash goes at once (no charge) and lifts the one it hits.
  await move(b, ahead(1), r + Math.PI);
  await expect.poll(async () => (await state(b)).you!.p).toEqual(ahead(1).map((v) => Math.round(v * 100) / 100));
  const up = await by3d(() => (isMobile ? touch(ko['brawl.smash'], -40) : key('KeyK', 'KeyQ')));
  expect(up.move).toBe('launcher');
  expect(up.hits.find((h) => h.peerId === them.peerId)?.launch.v[1]).toBeGreaterThan(0);
  // Scenario 3: in the air, down + smash. The server reads "in the air" from my position, so jump and press while rising.
  await expect(async () => {
    const s = await by3d(async () => {
      if (isMobile) {
        const [x, y] = await box(ko['room3d.jump']);
        await a.mouse.move(x, y);
        await a.mouse.down();
        await a.waitForTimeout(150);
        await a.mouse.up();
      } else await key('Space');
      await expect.poll(async () => (await state(a)).you!.p[1], { timeout: 2000, intervals: [20] }).toBeGreaterThan(1.3);
      if (isMobile) await touch(ko['brawl.smash'], 40);
      else await key('KeyK', 'KeyC');
    });
    expect(s.move).toBe('spike');
  }).toPass({ timeout: 30_000 });

  // The 2D screen: the skill direction button cycles none → 앞 → 위 → 아래.
  const dirButton = b.getByRole('button', { name: /^기술 방향/ });
  const turnTo = async (dir: 'none' | 'fwd' | 'up' | 'down') => {
    const want = b.getByRole('button', { name: ko['brawl.skillDir'].replace('{dir}', ko[`brawl.skillDir.${dir}`]), exact: true });
    for (let i = 0; i < 4 && !(await want.count()); i++) await dirButton.click();
    await expect(want).toBeVisible();
  };
  const by2d = (input: () => Promise<unknown>) => swingOf(b, seenB, them.peerId, input);
  await b.waitForTimeout(1500); // b lands from the launcher
  expect((await by2d(() => b.getByRole('button', { name: ko['brawl.jab'], exact: true }).click())).move).toBe('jab1');
  await turnTo('down');
  expect((await by2d(() => b.getByRole('button', { name: ko['brawl.jab'], exact: true }).click())).move).toBe('lowKick');
  await turnTo('up');
  expect((await by2d(() => b.getByRole('button', { name: ko['brawl.smash'], exact: true }).click())).move).toBe('launcher');
  // In the air: the 2D screen has no physics, so a pose half a metre up stays there.
  const { p } = (await state(b)).you!;
  await move(b, [p[0], 1.5, p[2]]);
  await expect.poll(async () => (await state(b)).you!.p[1]).toBe(1.5);
  await turnTo('down');
  expect((await by2d(() => b.getByRole('button', { name: ko['brawl.smash'], exact: true }).click())).move).toBe('spike');
});
