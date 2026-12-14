// The screen's brawl state (R3): the server clock estimate and each fighter's launch, replayed with the core flight.
// RoomStore applies the messages; screens ask flightPosition() every frame. The screen never judges (FR-031).
import { buildGrid, cellKey, makeArena } from '../../core/brawl/arena.ts';
import { positionAt, simulate, type Flight, type Launch } from '../../core/brawl/flight.ts';
import { damageColor } from '../../core/brawl/feel.ts';
import type { PoseInput } from '../../core/brawl/pose.ts';
import { TUNING } from '../../core/brawl/tuning.ts';
import type { ServerMessage } from '../../core/protocol.ts';
import type { Vec3 } from '../../core/themes.ts';
import { LOOKS } from './looks.ts';

// from/fromAt: where the fighter was drawn when the launch arrived, so a late one is caught up, not jumped to.
// stopUntil: the hitstop's end in server time (FR-020): the attacker's at + hitstopMs, a target's launch.t.
export type FighterView = { damage: number; launch: Launch | null; from: Vec3 | null; fromAt: number; knockedOut: boolean; stopUntil: number } & Partial<Body>;
// 005 T012: the last event of each kind that pose.ts and the hit looks (body.ts) read, all in server time. A look only.
type PoseIn = Required<PoseInput>;
type Move = Extract<ServerMessage, { t: 'swing' }>['move'];
// hit.real: the hits landed in the combo window so far (the N HIT counter); hit.move: the move that struck (its spark).
export type Body = { swing: PoseIn['swing']; hit: PoseIn['hit'] & { guarded: boolean; real: number; move: Move }; landed: PoseIn['landed']; ko: PoseIn['ko']; stance: PoseIn['stance'] };
export type BrawlState = {
  // min(received − at): the server clock read late, never early (R2).
  offset: number | null;
  fighters: Record<string, FighterView>;
  blocks: Extract<ServerMessage, { t: 'welcome' }>['arena']['blocks'];
  // When my next move is accepted, in server time (swing.readyAt of my swings: one readyAt for every move, 006 data-model).
  readyAt: number;
  // When my hitstun ends, in server time (hits[].stunMs on me): the server drops move.a until then (PR #122 review).
  stunUntil: number;
  // The last few hits and knock-outs, for the 2D live log (FR-033).
  log: LogEntry[];
  // Local time the last hit strong enough to shake arrived (FR-023), and the last finisher (LOOKS.finish).
  shakeAt: number;
  finishAt: number;
  // How big that finisher lands (finishPower), scaling its view kick and shake.
  finishPower: number;
  // FR-007: until when (server time) my jump is a chase jump, after a launcher of mine really launched someone.
  chaseUntil: number;
  // US4: the running match, and the last one's ranks until the next starts (FR-027).
  match: Pick<Running, 'endsAt' | 'players'> | null;
  result: Extract<ServerMessage, { t: 'match'; state: 'ended' }>['ranks'] | null;
};
type Running = Extract<ServerMessage, { t: 'match'; state: 'running' }>;
type Entry =
  | { kind: 'hit' | 'ko' | 'respawn'; peerId: string; by?: string; damage?: number }
  | { kind: 'start' | 'cancel' }
  | { kind: 'end'; ranks: NonNullable<BrawlState['result']> };
export type LogEntry = { id: number } & Entry;

export const initialBrawl: BrawlState = { offset: null, fighters: {}, blocks: [], readyAt: 0, stunUntil: 0, log: [], shakeAt: -Infinity, finishAt: -Infinity, finishPower: 1, chaseUntil: 0, match: null, result: null };
const LOG_SIZE = 5;
const logged = (s: BrawlState, ...entries: Entry[]): LogEntry[] => {
  let id = s.log.at(-1)?.id ?? 0;
  return [...s.log, ...entries.map((e) => ({ ...e, id: ++id }))].slice(-LOG_SIZE);
};
const ARENA = makeArena(TUNING);
const flights = new WeakMap<Launch, Flight>();

export const serverNow = (s: BrawlState, local: number) => local - (s.offset ?? 0);

// Over the channel's blocks when the launch is first replayed: the server sends a new launch whenever a block changes its path.
export function flightOf(launch: Launch, blocks: BrawlState['blocks']): Flight {
  let f = flights.get(launch);
  if (!f) flights.set(launch, (f = simulate(launch, buildGrid(ARENA, new Map(blocks.map(([cell, kind, hp]) => [cellKey(cell), kind ? { cell, kind, hp } : null]))), ARENA, TUNING)));
  return f;
}

const isDefault = (cell: readonly number[]) => ARENA.defaultBlocks.some((b) => b.cell.every((v, i) => v === cell[i]));

// Where a flying fighter is drawn at local time `local`, or null when not flying.
export function flightPosition(s: BrawlState, peerId: string, local: number): Vec3 | null {
  const f = s.fighters[peerId];
  if (!f?.launch) return null;
  const on = positionAt(flightOf(f.launch, s.blocks), f.launch, serverNow(s, local), TUNING);
  const k = f.from ? Math.min(1, (local - f.fromAt) / LOOKS.flight.catchUpMs) : 1;
  return k >= 1 || !f.from ? on : (on.map((v, i) => f.from![i] + (v - f.from![i]) * k) as Vec3);
}

const blank: FighterView = { damage: 0, launch: null, from: null, fromAt: 0, knockedOut: false, stopUntil: 0 };

// The looks every screen derives alike from server values (FR-024); the E2E hook compares them across screens.
export function feel(s: BrawlState, peerId: string) {
  const f = s.fighters[peerId] ?? blank;
  return { stopUntil: f.stopUntil, trail: !!f.launch, color: damageColor(f.damage, TUNING) };
}

export const stopped = (s: BrawlState, peerId: string, local: number) => serverNow(s, local) < (s.fighters[peerId]?.stopUntil ?? 0);

// How far the camera shakes now: the amplitude fading to 0 over durationMs, 0 when the device turned shaking off. A finisher shakes harder.
export function shakeOffset(s: BrawlState, local: number, on: boolean): number {
  const k = 1 - (local - s.shakeAt) / LOOKS.shake.durationMs;
  const f = 1 - (local - s.finishAt) / LOOKS.finish.durationMs;
  return on ? Math.max(k > 0 && k <= 1 ? LOOKS.shake.amplitude * k : 0, f > 0 && f <= 1 ? LOOKS.finish.shake * s.finishPower * f : 0) : 0;
}

// How many degrees the view narrows now after a finisher: the full kick at once, easing back over durationMs. 0 with shaking off.
export function fovKick(s: BrawlState, local: number, on: boolean): number {
  const f = 1 - (local - s.finishAt) / LOOKS.finish.durationMs;
  return on && f > 0 && f <= 1 ? LOOKS.finish.fovKick * s.finishPower * f * f : 0;
}

// How big a finisher lands: by the most real hits it ended (LOOKS.finish.power), so a long string ends in the biggest kick.
export function finishPower(real: number): number {
  const P = LOOKS.finish.power;
  return Math.round(Math.min(P.max, Math.max(P.min, P.base + P.perHit * real)) * 100) / 100;
}

// The moves that end a string with a big hit: their spark is heavy and they kick the view (LOOKS.finish).
export const FINISHERS: readonly Move[] = ['jab3', 'smash', 'airSmash', 'spike', 'push', 'lowSweep', 'sweep', 'quake', 'dash'];
const LAUNCHERS: readonly Move[] = ['rise', 'launcher', 'airLauncher'];

// pose: where each peer is drawn now (the store's pose, or its flight), for the catch-up start.
export function applyBrawl(s: BrawlState, msg: ServerMessage, received: number, pose: (peerId: string) => Vec3 | undefined, me: string | undefined): BrawlState {
  const without = (peerId: string) => Object.fromEntries(Object.entries(s.fighters).filter(([id]) => id !== peerId));
  // Someone who leaves mid-flight gets no landed or knocked_out, so their trail and flight go with them (PR #90 review).
  if (msg.t === 'peer_left') return msg.peerId in s.fighters ? { ...s, fighters: without(msg.peerId) } : s;
  if (!('at' in msg)) return s;
  const offset = Math.min(s.offset ?? Infinity, received - msg.at);
  const next = { ...s, offset };
  const set = (peerId: string, patch: Partial<FighterView>) => ({ ...next.fighters, [peerId]: { ...(next.fighters[peerId] ?? blank), ...patch } });
  const atZero = (ids: string[]) => ({ ...next.fighters, ...Object.fromEntries(ids.flatMap((id) => (next.fighters[id] ? [[id, { ...next.fighters[id], damage: 0 }]] : []))) });
  const launched = (peerId: string, launch: Launch) => {
    const late = serverNow(next, received) > launch.t;
    return { launch, from: late ? (flightPosition(s, peerId, received) ?? pose(peerId) ?? null) : null, fromAt: received };
  };
  switch (msg.t) {
    case 'welcome':
      return {
        ...initialBrawl,
        // A fresh estimate per connection, so a reconnect fixes a local clock that stepped forward.
        offset: received - msg.at,
        blocks: msg.arena.blocks,
        fighters: Object.fromEntries(msg.arena.fighters.map((f) => [f.peerId, { ...blank, damage: f.damage, launch: f.launch }])),
        match: msg.arena.match?.state === 'running' ? { endsAt: msg.arena.match.endsAt, players: msg.arena.match.players } : null,
      };
    case 'swing': {
      const swing = { move: msg.move, at: msg.at, hitstopMs: msg.hitstopMs, readyAt: msg.readyAt };
      let fighters = set(msg.peerId, { swing, ...(msg.hits.length ? { stopUntil: msg.at + msg.hitstopMs } : {}) });
      for (const h of msg.hits) {
        const hit = { at: msg.at, hitstopMs: h.hitstopMs, stunMs: h.stunMs, s: h.launch.s, guarded: h.guarded, real: h.real, move: msg.move };
        fighters = { ...fighters, [h.peerId]: { ...(fighters[h.peerId] ?? blank), damage: h.damage, stopUntil: h.launch.t, hit, ...launched(h.peerId, h.launch) } };
      }
      const log = logged(next, ...msg.hits.map((h) => ({ kind: 'hit' as const, peerId: h.peerId, by: msg.peerId, damage: h.damage })));
      const shakeAt = msg.hits.some((h) => h.launch.s >= LOOKS.shake.strengthFrom) ? received : s.shakeAt;
      const landed = msg.hits.some((h) => !h.guarded);
      const finished = landed && FINISHERS.includes(msg.move);
      const finishAt = finished ? received : s.finishAt;
      const power = finished ? finishPower(Math.max(...msg.hits.filter((h) => !h.guarded).map((h) => h.real))) : s.finishPower;
      // The server opens the chase only for a launch that is not a relaunch; a relaunched jump is simply ignored there.
      const chaseUntil = msg.peerId === me && landed && LAUNCHERS.includes(msg.move) ? msg.at + TUNING.chase.windowMs : s.chaseUntil;
      const stunUntil = Math.max(s.stunUntil, ...msg.hits.filter((h) => h.peerId === me).map((h) => msg.at + h.stunMs));
      return { ...next, fighters, log, shakeAt, finishAt, finishPower: power, chaseUntil, stunUntil, readyAt: msg.peerId === me ? msg.readyAt : s.readyAt };
    }
    case 'launch':
      return {
        ...next,
        fighters: set(msg.peerId, { ...launched(msg.peerId, msg.launch), ...(msg.wall && { damage: msg.wall.damage }) }),
        ...(msg.peerId === me && msg.launch.cause === 'chase' && { chaseUntil: 0 }),
      };
    case 'block': {
      // The diff against the default arena (welcome.arena.blocks): a placed block that is gone leaves no entry.
      const rest = s.blocks.filter(([cell]) => cellKey(cell) !== cellKey(msg.cell));
      const gone = msg.kind === null && !isDefault(msg.cell);
      return { ...next, blocks: gone ? rest : [...rest, [msg.cell, msg.kind, msg.hp]] };
    }
    case 'arena_reset':
      return { ...next, blocks: [] };
    case 'landed':
      return { ...next, fighters: set(msg.peerId, { launch: null, from: null, landed: { at: msg.at, end: msg.end } }) };
    case 'stance':
      return { ...next, fighters: set(msg.peerId, { stance: { s: msg.s, at: msg.at } }) };
    case 'knocked_out': {
      const match = next.match && msg.stocks !== null ? { ...next.match, players: next.match.players.map((p) => (p.peerId === msg.peerId ? { ...p, stocks: msg.stocks! } : p)) } : next.match;
      // Out of the match (FR-026): no respawn follows, the server already moved them to the room spawn (RoomStore places them).
      const fighters = msg.out ? without(msg.peerId) : set(msg.peerId, { launch: null, from: null, knockedOut: true, ko: { at: msg.at, respawnAt: msg.respawnAt } });
      return { ...next, fighters, match, log: logged(next, { kind: 'ko', peerId: msg.peerId }) };
    }
    case 'match':
      if (msg.state === 'cancelled') return { ...next, match: null, log: logged(next, { kind: 'cancel' }) };
      if (msg.state === 'ended') return { ...next, match: null, result: msg.ranks, fighters: atZero(msg.ranks.map((r) => r.peerId)), log: logged(next, { kind: 'end', ranks: msg.ranks }) };
      // running again during a match: someone left by the exit or a disconnect, only the stocks change.
      if (next.match) return { ...next, match: { endsAt: msg.endsAt, players: msg.players } };
      return { ...next, match: { endsAt: msg.endsAt, players: msg.players }, result: null, fighters: atZero(msg.players.map((p) => p.peerId)), log: logged(next, { kind: 'start' }) };
    case 'respawned':
      // The knock-out stays for the stand-up (GetUp); every other event goes.
      return { ...next, fighters: { ...next.fighters, [msg.peerId]: { ...blank, ko: next.fighters[msg.peerId]?.ko } }, stunUntil: msg.peerId === me ? 0 : s.stunUntil, log: logged(next, { kind: 'respawn', peerId: msg.peerId }) };
    default:
      return next;
  }
}
