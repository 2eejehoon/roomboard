// 006 T021 (US2 scenarios 1·2, FR-005·006·023): jab chains branch by direction on a 3D screen (PC keys, forward from W pressed
// in the same frame), and four chained hits on a 0% player show "4 HIT" on both screens. swing.move is read from the room socket.
import { expect, type Page } from '@playwright/test';
import { ko } from '../../src/client/i18n/ko.ts';
import { enter, move, newPage, state, swingsOf, test, withoutWebGL } from './helpers.ts';

// One press: key codes held together (the last one is the button), or button names clicked in order.
type Step = { keys: string[] } | { clicks: string[] };
type Driver = { __drive(steps: Step[]): Promise<void>; __sent?: () => void; __shown: string[] };

// Presses each step as soon as the last one's skill has gone out, like a player tapping ahead: the screen holds the jab until the
// hit time + the jab cooldown (FR-005). Runs in the page: Playwright's events and the page's timers trail a busy (software 3D)
// page by hundreds of ms, so pacing from the test lands every jab late, and a press while a jab is held is dropped.
function installDriver() {
  const w = window as unknown as Driver;
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    send.call(this, data);
    if (typeof data === 'string' && data.startsWith('{"t":"skill"')) w.__sent?.();
  };
  // The "N HIT" labels drawn, as they change: one shows for about a second, less than Playwright trails a slow page.
  w.__shown = [];
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      const el = target instanceof HTMLElement ? target : target.parentElement;
      const text = el?.textContent ?? '';
      if (el && el.style.display !== 'none' && / HIT$/.test(text) && !w.__shown.includes(text)) w.__shown.push(text);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
  const key = (type: string, code: string) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const press = (s: Step) => {
    if ('clicks' in s) {
      // One click a frame apart: the next click reads what React rendered after the last one (the skill direction).
      s.clicks.forEach((name, i) => setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.textContent === name)?.click(), i * 50));
      return;
    }
    const button = s.keys.at(-1)!;
    for (const code of s.keys) key('keydown', code);
    // The button goes up before the next press; the direction stays held past a frame or two so the frame that reads the
    // button also sees it.
    setTimeout(() => key('keyup', button), 30);
    setTimeout(() => s.keys.slice(0, -1).forEach((code) => key('keyup', code)), 200);
  };
  w.__drive = (steps) =>
    new Promise((done) => {
      let i = 0;
      w.__sent = () => {
        const step = steps[i++];
        if (step) setTimeout(() => press(step), 50);
        else done();
      };
      press(steps[i++]);
      setTimeout(done, 5000);
    });
}

test('006 US2: jab chains branch by direction, and four hits show 4 HIT', async ({ browser, isMobile }) => {
  test.skip(isMobile, 'keys on a PC; the phone reads forward / back by the same moveInput (unit tests)');
  test.setTimeout(120_000);
  const a = await newPage(browser);
  const b = await withoutWebGL(await newPage(browser));
  for (const page of [a, b]) await page.addInitScript(installDriver);
  const seenA = swingsOf(a);
  const seenB = swingsOf(b);
  const me = await enter(a);
  const them = await enter(b);
  await a.waitForTimeout(1500); // stay under 8 m/s from the spawn
  await move(a, [5.5, 0, 2.5]);
  await b.getByRole('button', { name: ko['brawl.enter'] }).click();
  for (const page of [a, b]) await expect.poll(async () => (await state(page)).you!.p[0]).toBeGreaterThan(20);
  // b waits at the entrance, out of reach while a's chains whiff.

  const mine = (page: Page) => (page === a ? seenA : seenB).filter((s) => s.peerId === (page === a ? me : them).peerId);
  const chain = async (page: Page, steps: Step[]) => {
    await page.waitForTimeout(1000); // past readyAt and the last chain's window
    const n = mine(page).length;
    await page.evaluate((steps) => (window as unknown as Driver).__drive(steps), steps);
    await expect.poll(() => mine(page).length).toBe(n + steps.length);
    return mine(page).slice(n);
  };
  const keys = (...held: string[]) => ({ keys: [...held, 'KeyJ'] });
  const moves = async (steps: Step[]) => (await chain(a, steps)).map((s) => s.move);

  // The first jab also waits for the 3D body (keys do nothing until the models and physics load; CI's software 3D is slow).
  await expect(async () => expect(await moves([keys()])).toEqual(['jab1'])).toPass({ timeout: 60_000 });
  // Scenario 2: after the 2nd hit forward / up / down + jab branch (a whiff keeps the chain too). Forward is W pressed with J in
  // one frame, read from the held key along the camera (a standing body has no speed, PR #122 review).
  await a.keyboard.press('KeyW', { delay: 300 }); // my body turns to the camera's forward, which W means
  expect(await moves([keys(), keys(), keys('KeyW')])).toEqual(['jab1', 'jab2', 'push']);
  expect(await moves([keys(), keys(), keys('KeyQ')])).toEqual(['jab1', 'jab2', 'rise']);
  expect(await moves([keys(), keys(), keys('KeyC')])).toEqual(['jab1', 'jab2', 'lowSweep']);

  // Scenario 1: the 2D player chains three jabs and forward + jab into a at 0% a metre in front. Each hit lands inside the last
  // one's stun, so the count runs 1 → 4 and "4 HIT" shows over a on a's 3D screen and in b's live log.
  const { p, r } = (await state(b)).you! as unknown as { p: number[]; r: number };
  await a.waitForTimeout(2500); // the server refuses a move faster than 8 m/s since my last one
  await move(a, [p[0] + Math.sin(r), 1, p[2] + Math.cos(r)]);
  const seenByB = async () => (await state(b)).peers.find((q) => q.peerId === me.peerId)!.p;
  await expect.poll(async () => Math.hypot((await seenByB())[0] - p[0], (await seenByB())[2] - p[2])).toBeLessThan(1.1);
  const jab = ko['brawl.jab'];
  const fwd = ko['brawl.skillDir'].replace('{dir}', ko['brawl.skillDir.none']);
  const hits = await chain(b, [{ clicks: [jab] }, { clicks: [jab] }, { clicks: [jab] }, { clicks: [fwd, jab] }]);
  expect(hits.map((s) => s.move)).toEqual(['jab1', 'jab2', 'jab3', 'push']);
  expect(hits.map((s) => s.hits.find((h) => h.peerId === me.peerId)?.real)).toEqual([1, 2, 3, 4]);
  await expect.poll(() => a.evaluate(() => (window as unknown as Driver).__shown)).toContain('4 HIT');
  await expect(b.getByText(/4 HIT/)).toBeVisible();
});
