// T015: one channel's brawl through RoomSession, with a fake clock.
import { describe, expect, it } from 'vitest';
import { buildGrid, makeArena, startPoint } from '../../../src/core/brawl/arena.ts';
import { positionAt, simulate } from '../../../src/core/brawl/flight.ts';
import { BrawlSession } from '../../../src/core/brawl/brawl-session.ts';
import { newFighter } from '../../../src/core/brawl/fighter.ts';
import { TUNING, type Tuning } from '../../../src/core/brawl/tuning.ts';
import { createChatFilter } from '../../../src/core/chat-filter.ts';
import type { ServerMessage } from '../../../src/core/protocol.ts';
import { createRoomData } from '../../../src/core/room-data.ts';
import { STANCE_RATE } from '../../../src/core/rate-bucket.ts';
import { RoomSession, type Outbox, type Participant } from '../../../src/core/room-session.ts';
import { THEMES } from '../../../src/core/themes.ts';

const arena = makeArena(TUNING);
const room = { id: 'seedroom01', title: '시드 방', description: '', roomData: createRoomData('cafe') };
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ex, , ez] = THEMES.cafe.arenaEntrance;
const EAST = Math.PI / 2;
const msgs = <T extends ServerMessage['t']>(out: Outbox, peerId: string, t: T) =>
  out.send.filter((s) => s.to === peerId && s.msg.t === t).map((s) => s.msg as Extract<ServerMessage, { t: T }>);
const send = (s: RoomSession, id: string, m: object, now: number) => s.receive(id, JSON.stringify(m), now);

// a and b in the arena, a at `at` facing east, b one metre east of a. The clock is past 10 s so every walk is allowed.
async function duel(at: [number, number, number] = [30.5, 1, 4.5], others: string[] = []) {
  const s = new RoomSession(room, { filter: createChatFilter([]), sign: async () => 'sig' });
  for (const [i, id] of ['a', 'b', ...others].entries()) {
    s.connect(id);
    await send(s, id, { t: 'join', v: 4, deviceKey: key(i + 1) }, 0);
    await send(s, id, { t: 'move', p: [ex + 0.5, 0, ez + 0.5], r: 0, a: 'walk' }, 2000);
  }
  await send(s, 'a', { t: 'move', p: at, r: EAST, a: 'idle' }, 10_000);
  await send(s, 'b', { t: 'move', p: [at[0] + 1, at[1], at[2]], r: -EAST, a: 'idle' }, 10_000);
  return s;
}

describe('BrawlSession: jab, flight, landing (FR-031, R2, R4)', () => {
  it('006: the direction picks the move; special waits for Phase 7 (ignored)', async () => {
    const s = await duel();
    expect(msgs(await send(s, 'a', { t: 'skill', k: 'special', d: 'up' }, 20_000), 'b', 'swing')).toEqual([]);
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'smash', d: 'up' }, 20_000), 'b', 'swing');
    expect(swing).toMatchObject({ k: 'smash', move: 'launcher', hits: [{ height: 'mid', real: 1, stunMs: 600 }] });
  });

  it('a jab sends swing to the channel, the nonce only to the attacker, and launches b after the hitstop', async () => {
    const s = await duel();
    const out = await send(s, 'a', { t: 'skill', k: 'jab', nonce: 's7' }, 20_000);
    const [mine] = msgs(out, 'a', 'swing');
    const [theirs] = msgs(out, 'b', 'swing');
    expect(mine).toEqual({ ...theirs, nonce: 's7' });
    expect(theirs).toEqual({
      t: 'swing',
      peerId: 'a',
      k: 'jab',
      move: 'jab1',
      step: 1,
      at: 20_000,
      hitstopMs: 35,
      readyAt: 20_000 + 35 + 290,
      // r is kept to 2 decimals (1.57), so the push is a hair off +x. A jab is a combo move (006 FR-010): 600 ms.
      // Gauge: 3% dealt × 2 for a, × 3 for b (FR-017).
      gauge: 6,
      hits: [{ peerId: 'b', damage: 3, guarded: false, hitstopMs: 35, height: 'high', stunMs: 600, real: 1, gauge: 9, launch: { t: 20_035, p: [31.5, 1, 4.5], v: [0.78, 0, 0.001], s: 1.3, cause: 'hit' } }],
    });
  });

  // PR #122 review: landing stands me up (pose.a idle), so it ends the crouch too; the 2D screen reads it from pose.a.
  it('006: landing ends a crouch as it sets pose.a to idle', async () => {
    const s = await duel();
    await send(s, 'b', { t: 'move', p: [31.5, 1, 4.5], r: -EAST, a: 'crouch' }, 15_000);
    expect(s.participant('b')?.fighter?.crouching).toBe(true);
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'jab', d: 'down' }, 20_000), 'b', 'swing');
    expect(swing).toMatchObject({ move: 'lowKick', hits: [{ peerId: 'b' }] });
    s.runEvents(s.nextEventAt()!);
    expect(s.participant('b')?.pose.a).toBe('idle');
    expect(s.participant('b')?.fighter?.crouching).toBe(false);
  });

  it('a whiff is an empty hits list and readyAt without a hitstop', async () => {
    const s = await duel();
    await send(s, 'b', { t: 'move', p: [34.5, 1, 4.5], r: 0, a: 'walk' }, 15_000);
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000), 'b', 'swing');
    expect(swing).toMatchObject({ hits: [], hitstopMs: 0, readyAt: 20_290 });
  });

  it('while flying, b moves are ignored (no peer_moved, no exit) and the landing comes as an event', async () => {
    const s = await duel();
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    const flying = await send(s, 'b', { t: 'move', p: [31.6, 1, 4.5], r: 0, a: 'walk', d: [1, 0] }, 20_040);
    expect(flying.send).toEqual([]);
    const landAt = s.nextEventAt()!;
    expect(landAt).toBeGreaterThan(20_035);
    expect(s.runEvents(landAt - 1).send).toEqual([]);
    const [landed] = msgs(s.runEvents(landAt), 'a', 'landed');
    expect(landed).toMatchObject({ peerId: 'b', end: 'land' });
    expect(Math.abs(landed.p[0] - 31.5 - 0.78 ** 2 / 12)).toBeLessThan(0.013);
    expect(s.participant('b')?.pose.p).toEqual(landed.p);
    expect(s.nextEventAt()).toBeNull();
  });

  it('ignores a jab in the cooldown or out of reach (FR-034) and from the peace zone (FR-013)', async () => {
    const s = await duel();
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    expect((await send(s, 'a', { t: 'skill', k: 'jab' }, 20_100)).send).toEqual([]);
    const peace = new RoomSession(room, { filter: createChatFilter([]), sign: async () => 'sig' });
    for (const [i, id] of ['a', 'b'].entries()) {
      peace.connect(id);
      await send(peace, id, { t: 'join', v: 4, deviceKey: key(i + 1) }, 0);
    }
    expect((await send(peace, 'a', { t: 'skill', k: 'jab' }, 5000)).send).toEqual([]);
  });

  it('judges a hit from the flight position now, not the last move', async () => {
    const s = await duel();
    await send(s, 'a', { t: 'skill', k: 'smash' }, 20_000);
    // b flies far east; a jab where b stood misses.
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, 21_000), 'a', 'swing');
    expect(swing.hits).toEqual([]);
  });
});

describe('005 stance (FR-016, research R5)', () => {
  it('guard on and off, an accepted roll and a smash charge reach the channel once each, with the server time', async () => {
    const s = await duel([30.5, 1, 4.5], ['c']);
    const stance = async (m: object, now: number) => msgs(await send(s, 'a', m, now), 'b', 'stance');
    expect(await stance({ t: 'guard', on: true }, 20_000)).toEqual([{ t: 'stance', peerId: 'a', s: 'guard', at: 20_000 }]);
    expect(await stance({ t: 'guard', on: true }, 20_050)).toEqual([]); // a repeat is no change
    expect(await stance({ t: 'guard', on: false }, 20_100)).toEqual([{ t: 'stance', peerId: 'a', s: 'guard_off', at: 20_100 }]);
    expect(await stance({ t: 'roll', d: [0, 1] }, 20_200)).toEqual([{ t: 'stance', peerId: 'a', s: 'roll', at: 20_200 }]);
    expect(await stance({ t: 'hold', k: 'smash' }, 21_000)).toEqual([{ t: 'stance', peerId: 'a', s: 'charge', at: 21_000 }]);
    // the third fighter in the channel sees it too
    expect(msgs(await send(s, 'a', { t: 'guard', on: true }, 22_000), 'c', 'stance')).toHaveLength(1);
  });

  it('a flood of guard toggles sends at most STANCE_RATE stances a second; the guard itself still changes (PR #132 review)', async () => {
    const s = await duel();
    let sent = 0;
    for (let i = 0; i < 40; i++) sent += msgs(await send(s, 'a', { t: 'guard', on: i % 2 === 0 }, 20_000), 'b', 'stance').length;
    expect(sent).toBe(STANCE_RATE.capacity);
    await send(s, 'a', { t: 'guard', on: true }, 20_000);
    expect(s.participant('a')?.fighter?.guarding).toBe(true);
    expect(msgs(await send(s, 'a', { t: 'guard', on: false }, 21_100), 'b', 'stance')).toHaveLength(1); // a second later the bucket has refilled
  });

  it('a refused roll or charge (no stamina, in hitstun) sends nothing', async () => {
    const s = await duel();
    for (let i = 0; i < 6; i++) await send(s, 'a', { t: 'roll', d: [0, 1] }, 20_000); // 6 × 15 of 100 stamina
    expect(msgs(await send(s, 'a', { t: 'roll', d: [0, 1] }, 20_000), 'b', 'stance')).toEqual([]);
    await send(s, 'b', { t: 'skill', k: 'jab' }, 30_000); // a in hitstun
    expect(msgs(await send(s, 'a', { t: 'hold', k: 'smash' }, 30_040), 'b', 'stance')).toEqual([]);
  });
});

describe('006 chain reach (R7, T013)', () => {
  // BrawlSession alone, so a tuning copy can be passed. a at x 30.5 faces east, b 1 m ahead at 0%.
  const pair = (t: Tuning) => {
    const b = new BrawlSession(makeArena(t), t, () => [0, 0, 4]);
    const man = (peerId: string, x: number, r: number): Participant => ({
      peerId,
      nickname: peerId,
      look: [0, 0, 0, 0, 0, 0, 0, 0],
      channel: 1,
      pose: { p: [x, 1, 4.5], r, a: 'idle' },
      lastMoveAt: 0,
      fighter: newFighter(0, t),
    });
    return { session: b, a: man('a', 30.5, EAST), b: man('b', 31.5, -EAST) };
  };
  // jab · jab · jab · fwd + jab, 350 apart from a standing a; the x of b at each hit.
  const chain = (t: Tuning) => {
    const { session, a, b } = pair(t);
    const members = [a, b];
    const presses = [
      ['jab', 'none'],
      ['jab', 'none'],
      ['jab', 'none'],
      ['jab', 'fwd'],
    ] as const;
    return presses.map(([k, d], i) => {
      const now = 20_000 + i * 350;
      session.runEvents(members, now);
      const out = session.handle(a, { t: 'skill', k, d }, members, now);
      const swing = out.send.find((x) => x.to === 'a' && x.msg.t === 'swing')!.msg as Extract<ServerMessage, { t: 'swing' }>;
      return { move: swing.move, hit: swing.hits[0] };
    });
  };

  it('at 0% all four hits of jab · jab · jab · push 350 apart reach (b at 1.06 · 1.07 · 1.18 m when hit)', () => {
    const hits = chain(TUNING);
    expect(hits.map((h) => h.move)).toEqual(['jab1', 'jab2', 'jab3', 'push']);
    expect(hits.map((h) => h.hit && Number((h.hit.launch.p[0] - 30.5).toFixed(2)))).toEqual([1, 1.06, 1.07, 1.18]);
    expect(hits.map((h) => h.hit.real)).toEqual([1, 2, 3, 4]);
  });

  it('with chainSpeedScale 1 (004 speeds) the 4th hit misses; a lone jab pushes as in 004', () => {
    const hits = chain({ ...TUNING, combo: { ...TUNING.combo, chainSpeedScale: 1 } });
    expect(hits[3].hit).toBeUndefined();
    // The hit that opens the window is not scaled: the 004 jab launch.
    expect(chain(TUNING)[0].hit.launch.v).toEqual([0.78, 0, 0]);
  });
});

describe('BrawlSession: knock-out and respawn (FR-005, FR-006)', () => {
  it('a smash off the edge knocks out at koY, then respawns 3 s later at a start at 0%', async () => {
    const s = await duel([41.5, 1, 4.5]);
    const swing = msgs(await send(s, 'a', { t: 'skill', k: 'smash' }, 20_000), 'a', 'swing')[0];
    expect(swing.hits[0]).toMatchObject({ damage: 12, launch: { s: 20.4 } });
    const koAt = s.nextEventAt()!;
    const [ko] = msgs(s.runEvents(koAt), 'b', 'knocked_out');
    expect(ko).toEqual({ t: 'knocked_out', peerId: 'b', respawnAt: Math.round(koAt) + 3000, stocks: null, out: false, at: Math.round(koAt) });
    expect((await send(s, 'b', { t: 'skill', k: 'jab' }, koAt + 100)).send).toEqual([]);
    expect(s.nextEventAt()).toBe(Math.round(koAt) + 3000);
    const [back] = msgs(s.runEvents(Math.round(koAt) + 3000), 'a', 'respawned');
    expect(back).toEqual({ t: 'respawned', peerId: 'b', p: startPoint(arena, 1), at: Math.round(koAt) + 3000 });
    expect(s.participant('b')?.fighter).toMatchObject({ damage: 0, flight: null, knockedOutAt: null });
    expect(s.participant('b')?.pose.p).toEqual(startPoint(arena, 1));
  });

  it('walking off the side of the island falls freely (no correction) until koY, then knocks out (PR #87 review)', async () => {
    const s = await duel([20.5, 1, 4.5]);
    expect((await send(s, 'a', { t: 'move', p: [19.6, 0.5, 4.5], r: 0, a: 'jump' }, 20_100)).send.map((m) => m.msg.t)).not.toContain('correction');
    expect((await send(s, 'a', { t: 'move', p: [19.4, -4, 4.5], r: 0, a: 'jump' }, 21_000)).send.map((m) => m.msg.t)).not.toContain('correction');
    const out = await send(s, 'a', { t: 'move', p: [19.3, arena.koY - 0.5, 4.5], r: 0, a: 'jump' }, 21_800);
    expect(msgs(out, 'b', 'knocked_out')[0]).toMatchObject({ peerId: 'a' });
  });

  it('a real free fall off the edge (9.81 m/s², a move every 200 ms) is never corrected and ends in a knock-out (PR #87 review)', async () => {
    const s = await duel([20.5, 1, 4.5]);
    const seen: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const t = i * 0.2;
      const out = await send(s, 'a', { t: 'move', p: [19.5, 1 - 0.5 * 9.81 * t * t, 4.5], r: 0, a: 'jump' }, 20_000 + i * 200);
      seen.push(...out.send.filter((m) => m.to === 'a').map((m) => m.msg.t));
      if (seen.includes('knocked_out')) break;
    }
    expect(seen).not.toContain('correction');
    expect(seen).toContain('knocked_out');
  });

  it('a fighter cannot walk from the arena into the room: the room is reached only through the exit (R5, PR #87 review)', async () => {
    const s = await duel([20.5, 1, 4.5]);
    await send(s, 'a', { t: 'move', p: [12, 0, 4.5], r: 0, a: 'walk' }, 22_000);
    const out = await send(s, 'a', { t: 'move', p: [5.5, 0, 4], r: 0, a: 'walk' }, 24_000);
    expect(msgs(out, 'a', 'correction')).toHaveLength(1);
    expect(s.participant('a')?.fighter).toBeDefined();
  });

  it('nobody outside the arena box is hit or hits (FR-013), even with a fighter state', async () => {
    const s = await duel();
    s.participant('b')!.pose.p = [12, 0, 4.5];
    s.participant('a')!.pose.p = [11, 0, 4.5];
    expect((await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000)).send).toEqual([]);
  });

  it('walking off the edge knocks out by the height the client sends (R4 shortcut)', async () => {
    const s = await duel();
    const out = await send(s, 'b', { t: 'move', p: [31.5, arena.koY - 0.5, 4.5], r: 0, a: 'jump' }, 21_000);
    expect(msgs(out, 'a', 'knocked_out')[0]).toMatchObject({ peerId: 'b', respawnAt: 24_000 });
  });
});

describe('BrawlSession: counter window (US1-7)', () => {
  it('a lone smash keeps the 004 hitstun (cap 300), so the fighter acts before the attacker can (006 FR-012)', async () => {
    const s = await duel();
    s.participant('b')!.fighter!.damage = 100;
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'smash' }, 20_000), 'a', 'swing');
    expect(swing.hits[0].stunMs).toBe(TUNING.hitstunMaxMs);
    expect(s.participant('b')!.fighter!.stunUntil).toBeLessThanOrEqual(swing.readyAt - 80);
  });

  it('a lone jab is a combo move: the combo hitstun 600, and readyAt 325 (006 FR-012)', async () => {
    const s = await duel();
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000), 'a', 'swing');
    expect(swing.hits[0]).toMatchObject({ stunMs: TUNING.combo.stunMaxMs, real: 1 });
    expect(swing.readyAt).toBe(20_325);
  });

  it('guard in front cuts the jab to 0.212; a throw goes through the guard', async () => {
    const s = await duel();
    await send(s, 'b', { t: 'guard', on: true }, 19_000);
    const [jab] = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000), 'a', 'swing');
    expect(jab.hits[0]).toMatchObject({ guarded: true, damage: 1, launch: { s: 0.212 } });
    const [thrown] = msgs(await send(s, 'a', { t: 'skill', k: 'throw' }, 25_000), 'a', 'swing');
    expect(thrown.hits[0]).toMatchObject({ guarded: false, damage: 11 });
  });

  it('a roll makes the fighter untouchable for 300 ms', async () => {
    const s = await duel();
    await send(s, 'b', { t: 'roll', d: [0, 1] }, 19_900);
    expect(msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000), 'a', 'swing')[0].hits).toEqual([]);
  });
});

describe('BrawlSession: theme change (FR-013, PR #84 review)', () => {
  it('a theme change sends fighters to the peace-zone spawn unarmed: no fighters in welcome, nothing to hit', async () => {
    const s = await duel();
    s.update({ ...room, roomData: createRoomData('library') }, true, 30_000);
    s.connect('c');
    const welcome = msgs(await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 30_100), 'c', 'welcome')[0];
    expect(welcome.arena.fighters).toEqual([]);
    expect((await send(s, 'a', { t: 'skill', k: 'jab' }, 30_200)).send).toEqual([]);
    expect(s.participant('b')?.fighter).toBeUndefined();
  });
});

describe('BrawlSession: blocks (US3, FR-015~017, FR-034, R9)', () => {
  // a at [30.5, 1, 4.5] (cell [10, 1, 4]) facing east, b moved out of the way.
  const builder = async () => {
    const s = await duel();
    await send(s, 'b', { t: 'move', p: [34.5, 1, 9.5], r: 0, a: 'walk' }, 15_000);
    return s;
  };

  it('places a block in front for the whole channel and in welcome; an occupied cell is ignored', async () => {
    const s = await builder();
    const out = await send(s, 'a', { t: 'block', op: 'place', kind: 'dirt', h: 0 }, 20_000);
    for (const id of ['a', 'b']) expect(msgs(out, id, 'block')).toEqual([{ t: 'block', cell: [11, 1, 4], kind: 'dirt', hp: 1, at: 20_000 }]);
    expect((await send(s, 'a', { t: 'block', op: 'place', kind: 'stone', h: 0 }, 21_000)).send).toEqual([]);
    s.connect('c');
    const [welcome] = msgs(await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 22_000), 'c', 'welcome');
    expect(welcome.arena.blocks).toEqual([[[11, 1, 4], 'dirt', 1]]);
  });

  it('breaks the floor in front below in four hits, then nothing is left to hit', async () => {
    const s = await builder();
    const hps = [];
    for (let i = 0; i < 5; i++) hps.push(...msgs(await send(s, 'a', { t: 'block', op: 'break', h: -1 }, 20_000 + i * 1000), 'b', 'block').map((m) => [m.kind, m.hp]));
    expect(hps).toEqual([['stone', 3], ['stone', 2], ['stone', 1], [null, 0]]);
  });

  it('nothing from the peace zone or onto a body, and over 4 a second is rate_limited {scope: block} to the sender only', async () => {
    const s = await builder();
    await send(s, 'b', { t: 'move', p: [31.5, 1, 4.5], r: 0, a: 'walk' }, 16_000);
    expect((await send(s, 'a', { t: 'block', op: 'place', kind: 'dirt', h: 0 }, 20_000)).send, 'b stands there').toEqual([]);
    const outs = [];
    for (let i = 0; i < 5; i++) outs.push(await send(s, 'a', { t: 'block', op: 'break', h: -1 }, 21_000));
    expect(outs.slice(0, 4).every((o) => msgs(o, 'b', 'block').length === 1)).toBe(true);
    expect(outs[4].send).toEqual([{ to: 'a', msg: { t: 'rate_limited', scope: 'block', retryAfterMs: 250 } }]);
    s.connect('c');
    await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 30_000);
    expect((await send(s, 'c', { t: 'block', op: 'break', h: -1 }, 31_000)).send).toEqual([]);
  });
});

describe('BrawlSession: walls (US3 scenarios 3~5, FR-019)', () => {
  // b with its back 3 cm from a dirt wall at x = 32 (cell [12, 1, 4]); a jab at 0% slides about 5 cm (strength 1.3).
  const walled = async () => {
    const s = await duel([30.9, 1, 4.5]);
    await send(s, 'b', { t: 'move', p: [34.5, 1, 9.5], r: 0, a: 'walk' }, 15_000);
    await send(s, 'a', { t: 'move', p: [30.9, 1, 4.5], r: EAST, a: 'idle' }, 15_500);
    // a places the wall from [31.5, ...]: cell [11, ...] facing east puts it at [12, 1, 4].
    await send(s, 'a', { t: 'move', p: [31.5, 1, 4.5], r: EAST, a: 'idle' }, 16_000);
    await send(s, 'a', { t: 'block', op: 'place', kind: 'dirt', h: 0 }, 16_100);
    await send(s, 'a', { t: 'move', p: [30.9, 1, 4.5], r: EAST, a: 'idle' }, 16_500);
    await send(s, 'b', { t: 'move', p: [31.97, 1, 4.5], r: -EAST, a: 'walk' }, 17_000);
    return s;
  };

  it('a weak hit into dirt bounces back with extra damage as a new launch {cause: wall}', async () => {
    const s = await walled();
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    const wallAt = s.nextEventAt()!;
    const [launch] = msgs(s.runEvents(wallAt), 'a', 'launch');
    expect(launch).toMatchObject({ peerId: 'b', launch: { p: [32, 1, 4.5], s: 0.65, cause: 'wall' }, wall: { result: 'bounce', damage: 4, cell: [12, 1, 4] } });
    expect(launch.launch.v[0]).toBeLessThan(0);
    expect(s.participant('b')!.fighter!.damage).toBeCloseTo(3.65);
  });

  it('a guard press just before the wall techs: landed {end: tech}, no extra damage, hitstun over', async () => {
    const s = await walled();
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    await send(s, 'b', { t: 'guard', on: true }, 20_020);
    const wallAt = s.nextEventAt()!;
    const [landed] = msgs(s.runEvents(wallAt), 'a', 'landed');
    expect(landed).toMatchObject({ peerId: 'b', end: 'tech' });
    expect(landed.p.slice(0, 2)).toEqual([32, 1]);
    expect(s.participant('b')!.fighter!).toMatchObject({ damage: 3, flight: null, stunUntil: landed.at });
    // 006 C18: the tech closes the open combo window there, so a hit before the jab's 600 is a new (protected) window, real 1.
    expect(s.participant('b')!.fighter!.combo).toMatchObject({ until: landed.at, closedAt: landed.at });
    await send(s, 'b', { t: 'guard', on: false }, 20_390);
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, 20_400), 'a', 'swing');
    expect(swing.hits[0]).toMatchObject({ real: 1, stunMs: 540 });
  });

  it('a smash breaks the dirt and flies on; the block is gone for a newcomer, with no block message', async () => {
    const s = await walled();
    await send(s, 'a', { t: 'hold', k: 'smash' }, 19_900);
    await send(s, 'a', { t: 'skill', k: 'smash' }, 20_000);
    const out = s.runEvents(s.nextEventAt()!);
    expect(msgs(out, 'a', 'launch')[0]).toMatchObject({ peerId: 'b', launch: { cause: 'wall' }, wall: { result: 'break', cell: [12, 1, 4] } });
    expect(msgs(out, 'a', 'block')).toEqual([]);
    s.connect('c');
    const [welcome] = msgs(await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 20_500), 'c', 'welcome');
    expect(welcome.arena.blocks).toEqual([]);
  });

  it('a block placed on a flying fighter’s path relaunches it from where it is now {cause: block}', async () => {
    // b flies east along z 4 from a full smash (32.4, about y 2.5 at x 34); c builds at eye height in [14, 2, 4], ahead of it.
    const s = await duel([30.5, 1, 4.5], ['c']);
    await send(s, 'c', { t: 'move', p: [33.5, 1, 4.5], r: EAST, a: 'walk' }, 15_000);
    await send(s, 'a', { t: 'hold', k: 'smash' }, 19_000);
    await send(s, 'a', { t: 'skill', k: 'smash' }, 20_000);
    const before = s.nextEventAt()!;
    const out = await send(s, 'c', { t: 'block', op: 'place', kind: 'stone', h: 1 }, 20_200);
    const [relaunch] = msgs(out, 'a', 'launch');
    expect(relaunch).toMatchObject({ peerId: 'b', at: 20_200, launch: { t: 20_200, cause: 'block' } });
    expect(s.nextEventAt()).not.toBe(before);
  });

  it('006 R5: a block relaunch keeps the flight\'s gravity scale g', async () => {
    const s = await duel([30.5, 1, 4.5], ['c']);
    await send(s, 'c', { t: 'move', p: [33.5, 1, 4.5], r: EAST, a: 'walk' }, 15_000);
    await send(s, 'a', { t: 'hold', k: 'smash' }, 19_000);
    await send(s, 'a', { t: 'skill', k: 'smash' }, 20_000);
    const b = s.participant('b')!.fighter!;
    b.flight = { ...b.flight!, g: 1.3 };
    const [relaunch] = msgs(await send(s, 'c', { t: 'block', op: 'place', kind: 'stone', h: 1 }, 20_200), 'a', 'launch');
    expect(relaunch.launch).toMatchObject({ cause: 'block', g: 1.3 });
  });

  it('breaking the wall a flight is about to hit relaunches it {cause: block}; no wall bounce follows (PR #91 review)', async () => {
    const s = await walled();
    s.connect('c');
    await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 0);
    await send(s, 'c', { t: 'move', p: [ex + 0.5, 0, ez + 0.5], r: 0, a: 'walk' }, 2000);
    // c east of the wall facing west: its target is the wall cell [12, 1, 4].
    await send(s, 'c', { t: 'move', p: [33.5, 1, 4.5], r: -EAST, a: 'walk' }, 17_000);
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    const out = await send(s, 'c', { t: 'block', op: 'break', h: 0 }, 20_040);
    expect(msgs(out, 'a', 'block')).toEqual([{ t: 'block', cell: [12, 1, 4], kind: null, hp: 0, at: 20_040 }]);
    expect(msgs(out, 'a', 'launch')).toMatchObject([{ peerId: 'b', launch: { cause: 'block' } }]);
    const later = s.runEvents(25_000);
    expect(msgs(later, 'a', 'launch').filter((m) => m.wall)).toEqual([]);
  });

  it('a block that is not on any path relaunches nobody', async () => {
    const s = await duel();
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    s.connect('c');
    await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 20_005);
    await send(s, 'c', { t: 'move', p: [ex + 0.5, 0, ez + 0.5], r: 0, a: 'walk' }, 20_006);
    await send(s, 'c', { t: 'move', p: [24.5, 1, 20.5], r: 0, a: 'walk' }, 20_007);
    const out = await send(s, 'c', { t: 'block', op: 'place', kind: 'dirt', h: 0 }, 20_010);
    expect(msgs(out, 'a', 'launch')).toEqual([]);
  });
});

describe('RoomSession.resetArenas (FR-040, R10)', () => {
  it('clears every channel’s blocks; arena people respawn at a start at 0% after arena_reset; the peace zone only hears it', async () => {
    const s = await duel();
    await send(s, 'a', { t: 'block', op: 'break', h: -1 }, 19_000);
    await send(s, 'a', { t: 'skill', k: 'jab' }, 20_000);
    s.connect('c');
    await send(s, 'c', { t: 'join', v: 4, deviceKey: key(9) }, 20_100);
    const out = s.resetArenas(21_000);
    expect(out.send.filter((m) => m.to === 'b').map((m) => m.msg.t)).toEqual(['arena_reset', 'respawned', 'respawned']);
    // c in the peace zone sees the arena too: it hears the same, but stays where it is.
    expect(out.send.filter((m) => m.to === 'c').map((m) => m.msg.t)).toEqual(['arena_reset', 'respawned', 'respawned']);
    expect(s.participant('c')!.pose.p).toEqual(THEMES.cafe.spawn);
    expect(s.participant('b')!.fighter).toMatchObject({ damage: 0, flight: null });
    expect(arena.starts.map((_, i) => startPoint(arena, i))).toContainEqual(s.participant('b')!.pose.p);
    s.connect('d');
    const [welcome] = msgs(await send(s, 'd', { t: 'join', v: 4, deviceKey: key(10) }, 21_100), 'd', 'welcome');
    expect(welcome.arena.blocks).toEqual([]);
  });
});

describe('BrawlSession: the chase jump and the spike bounce (FR-007, FR-008, FR-009, R6)', () => {
  // jab, jab, up + jab: the rise launcher lands on b.
  async function risen() {
    const s = await duel();
    let now = 20_000;
    let swing = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, now), 'b', 'swing')[0];
    now = swing.readyAt;
    swing = msgs(await send(s, 'a', { t: 'skill', k: 'jab' }, now), 'b', 'swing')[0];
    now = swing.readyAt;
    swing = msgs(await send(s, 'a', { t: 'skill', k: 'jab', d: 'up' }, now), 'b', 'swing')[0];
    expect(swing).toMatchObject({ move: 'rise', hits: [{ peerId: 'b', guarded: false }] });
    return { s, at: now, swing };
  }

  it('an air jump within 0.5 s of the launcher jumps from the ground toward where b will be 0.3 s later', async () => {
    const { s, at, swing } = await risen();
    const now = at + TUNING.chase.windowMs;
    const [launch] = msgs(await send(s, 'a', { t: 'air', k: 'jump' }, now), 'b', 'launch');
    expect(launch).toMatchObject({ peerId: 'a', at: now, launch: { t: now, s: 0, cause: 'chase' } });
    const a = s.participant('a')!;
    expect(a.fighter!.airJumps).toBe(TUNING.air.jumps - 1);
    // The jump meets b: where a's flight is leadMs later is where b's is, within the rounding.
    const T = TUNING.chase.leadMs / 1000;
    const [p, v] = [launch.launch.p, launch.launch.v];
    const meet = [p[0] + v[0] * T, p[1] + v[1] * T - (TUNING.gravity * T * T) / 2, p[2] + v[2] * T];
    const bf = s.participant('b')!.fighter!.flight!;
    expect(bf).toEqual(swing.hits[0].launch);
    const there = positionAt(simulate(bf, buildGrid(arena, new Map()), arena, TUNING), bf, now + TUNING.chase.leadMs, TUNING);
    // It arrives level with b, standoff metres short along the way across, so b is in front and in reach.
    expect(Math.abs(meet[1] - there[1])).toBeLessThan(0.02);
    expect(Math.abs(there[0] - meet[0] - TUNING.chase.standoff)).toBeLessThan(0.02);
  });

  it('one air jump per launcher: the same jump again, or at 501 ms, is no chase', async () => {
    const late = await risen();
    expect(msgs(await send(late.s, 'a', { t: 'air', k: 'jump' }, late.at + TUNING.chase.windowMs + 1), 'b', 'launch')).toEqual([]);
    const { s, at } = await risen();
    await send(s, 'a', { t: 'air', k: 'jump' }, at + 100);
    expect(s.participant('a')!.fighter!).toMatchObject({ chaseUntil: 0, chaseTarget: null });
  });

  // rise, the chase jump, then down + smash where the jump meets b: a spike.
  async function spiked() {
    const { s, at } = await risen();
    const jumpAt = at + 200;
    await send(s, 'a', { t: 'air', k: 'jump' }, jumpAt);
    const now = jumpAt + TUNING.chase.leadMs;
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'smash', d: 'down' }, now), 'b', 'swing');
    expect(swing).toMatchObject({ move: 'spike', hits: [{ peerId: 'b', guarded: false }] });
    expect(swing.hits[0].launch.v[1]).toBeLessThan(0);
    return { s, now };
  }
  // Runs the events in order, keeping what reached a about b.
  function play(s: RoomSession, until = 40_000) {
    const seen: (ServerMessage & { peerId: string })[] = [];
    for (let at = s.nextEventAt(); at !== null && at <= until; at = s.nextEventAt())
      for (const o of s.runEvents(at).send) if (o.to === 'a' && 'peerId' in o.msg && o.msg.peerId === 'b') seen.push(o.msg as ServerMessage & { peerId: string });
    return seen;
  }

  it('the air hits carry the combo on while b flies: the spike is the fourth real hit (US3-1)', async () => {
    const r = await risen();
    await send(r.s, 'a', { t: 'air', k: 'jump' }, r.at + 200);
    const [spike] = msgs(await send(r.s, 'a', { t: 'skill', k: 'smash', d: 'down' }, r.at + 500), 'b', 'swing');
    expect(spike.hits[0]).toMatchObject({ real: 4, launch: { g: expect.any(Number) } });
  });

  // PR #140 review (FR-010): flying is no reason to keep the window open; once the stun ends, a hit opens a new window.
  it('a hit after the launcher stun ends opens a new window even while b still flies', async () => {
    const r = await risen();
    const b = r.s.participant('b')!.fighter!;
    expect(b.stunUntil).toBe(r.at + TUNING.combo.stunMaxMs);
    b.stunUntil = b.combo.until = r.at + 100; // as if the stun were short: b still flies after it
    await send(r.s, 'a', { t: 'air', k: 'jump' }, r.at + 200);
    const [spike] = msgs(await send(r.s, 'a', { t: 'skill', k: 'smash', d: 'down' }, r.at + 500), 'b', 'swing');
    expect(spike.hits[0]).toMatchObject({ real: 1 });
  });

  it('a spike that comes down on the floor bounces b up once at half the speed, then b lands', async () => {
    const { s } = await spiked();
    const seen = play(s);
    const bounce = seen.find((m) => m.t === 'launch') as Extract<ServerMessage, { t: 'launch' }>;
    expect(bounce.launch).toMatchObject({ cause: 'bounce' });
    expect(bounce.launch.v[1]).toBeGreaterThan(0);
    expect(Number.isInteger(bounce.launch.p[1])).toBe(true);
    expect(seen.filter((m) => m.t === 'launch')).toHaveLength(1);
    expect(seen.at(-1)).toMatchObject({ t: 'landed', end: 'land' });
    expect(s.participant('b')!.fighter!.combo).toMatchObject({ bounces: 1, spiked: false });
  });

  it('a guard pressed just before the spike lands techs: b stands, no bounce', async () => {
    const { s } = await spiked();
    const landAt = s.nextEventAt()!;
    // The first event may be a's own landing; guard just before b's.
    const seen: ServerMessage[] = [];
    for (let at: number | null = landAt; at !== null; at = s.nextEventAt()) {
      if (s.participant('b')!.fighter!.flight && at - 50 > 0) await send(s, 'b', { t: 'guard', on: true }, at - 50);
      for (const o of s.runEvents(at).send) if (o.to === 'a' && 'peerId' in o.msg && o.msg.peerId === 'b') seen.push(o.msg);
    }
    expect(seen.filter((m) => m.t === 'launch')).toEqual([]);
    expect(seen.find((m) => m.t === 'landed')).toMatchObject({ end: 'tech' });
  });

  // PR #140 review: a teched spike leaves no spike behind, so b's own chase landing after it is a plain landing.
  it('after a teched spike, b chases a and lands without a bounce', async () => {
    const { s } = await spiked();
    for (let at: number | null = s.nextEventAt(); at !== null && s.participant('b')!.fighter!.flight; at = s.nextEventAt()) {
      if (at - 50 > 0) await send(s, 'b', { t: 'guard', on: true }, at - 50);
      s.runEvents(at);
    }
    await send(s, 'b', { t: 'guard', on: false }, 30_000);
    for (let at = s.nextEventAt(); at !== null && at < 31_000; at = s.nextEventAt()) s.runEvents(at);
    expect(s.participant('b')!.fighter!.combo.spiked).toBe(false);
    const bf = s.participant('b')!.fighter!;
    [bf.chaseUntil, bf.chaseTarget, bf.stunUntil] = [31_500, 'a', 0];
    s.participant('a')!.fighter!.flight = { t: 31_000, p: s.participant('a')!.pose.p, v: [0, 6, 0], s: 0, cause: 'air' };
    expect(msgs(await send(s, 'b', { t: 'air', k: 'jump' }, 31_100), 'b', 'launch')[0]).toMatchObject({ launch: { cause: 'chase' } });
    const seen = play(s);
    expect(seen.filter((m) => m.t === 'launch')).toEqual([]);
    expect(seen.find((m) => m.t === 'landed')).toMatchObject({ end: 'land' });
  });

  it('a chase jump after the target landed is a normal air jump', async () => {
    const { s, at } = await risen();
    const af = s.participant('a')!.fighter!;
    s.participant('b')!.fighter!.flight = null; // b already landed
    af.flight = { t: at, p: s.participant('a')!.pose.p, v: [0, 6, 0], s: 0, cause: 'air' };
    const [launch] = msgs(await send(s, 'a', { t: 'air', k: 'jump' }, at + 100), 'a', 'launch');
    expect(launch).toMatchObject({ launch: { cause: 'air' } });
  });

  it('a guarded launcher opens no chase', async () => {
    const s = await duel();
    await send(s, 'b', { t: 'guard', on: true }, 19_000);
    const [swing] = msgs(await send(s, 'a', { t: 'skill', k: 'smash', d: 'up' }, 20_000), 'b', 'swing');
    expect(swing.hits[0]?.guarded ?? true).toBe(true);
    expect(s.participant('a')!.fighter!.chaseUntil).toBe(0);
  });
});
