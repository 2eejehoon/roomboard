// One channel's brawl (plan.md, R2): messages in, an Outbox out, and the time of the next event for the room DO's one alarm.
// Fighter state lives on each Participant (the socket attachment, R6); this class holds the channel's blocks and flights.
import type { ClientMessage, ServerMessage } from '../protocol.ts';
import type { Outbox, Participant } from '../room-session.ts';
import type { Vec3 } from '../themes.ts';
import { buildGrid, canPlace, cellKey, hitBlock, inArena, placeBlock, removeBlock, startPoint, targetCell, type Arena, type Block, type Cell, type Changes, type Grid } from './arena.ts';
import { comboBounce, comboHit, cutStun } from './combo.ts';
import { canAct, commitSkill, facesFront, holdSmash, newFighter, setGuard, takeHit, tryRoll, trySkill, type Fighter } from './fighter.ts';
import { crosses, hitWall, onGround, positionAt, simulate, type Flight, type Launch } from './flight.ts';
import { chainSpeedScale, facingDir, launchVector, resolveHit, roundTo, steer } from './knockback.ts';
import type { Dir, MoveId } from './moves.ts';
import { inArea, postureOf, postureResult } from './posture.ts';
import { isOver, playing, ranks, startMatch, type Match } from './match.ts';
import type { Tuning } from './tuning.ts';

export type BrawlMessage = Exclude<ClientMessage, { t: 'join' | 'move' | 'chat' }>;
type ArenaView = Extract<ServerMessage, { t: 'welcome' }>['arena'];
type Hit = Extract<ServerMessage, { t: 'swing' }>['hits'][number];
type Armed = Participant & { fighter: Fighter };
type BlockMsg = Extract<BrawlMessage, { t: 'block' }>;
// What the room DO stores in arena:<channel> (R6): the block diff and the running match.
export type ArenaRecord = { blocks: ArenaView['blocks']; match?: Match };

const armed = (p: Participant): p is Armed => !!p.fighter;
const none: Outbox = { send: [] };
const everyone = (members: Participant[], msg: ServerMessage): Outbox => ({ send: members.map((p) => ({ to: p.peerId, msg })) });

export class BrawlSession {
  readonly changed: Changes = new Map();
  // Set when the blocks change; the room DO stores them (arena:<channel>, R6) and clears it.
  dirty = false;
  // Set when the match starts, loses a stock or ends; the room DO writes it at once (R6) and clears it.
  matchDirty = false;
  private match: Match | null = null;
  private readonly arena: Arena;
  private readonly tuning: Tuning;
  // The room's peace-zone spawn, where an eliminated player goes (FR-026); the theme can change.
  private readonly spawn: () => Vec3;
  private grid: Grid;
  private readonly flights = new WeakMap<Launch, Flight>();

  constructor(arena: Arena, tuning: Tuning, spawn: () => Vec3) {
    this.arena = arena;
    this.tuning = tuning;
    this.spawn = spawn;
    this.grid = buildGrid(arena, this.changed);
  }

  // FR-026: nobody walks in while a match runs.
  get open(): boolean {
    return !this.match;
  }

  enter(me: Participant, now: number): void {
    me.fighter = newFighter(now, this.tuning);
  }

  // The server owns the position while flying, in hitstun or knocked out (R4); the client's move.p is ignored then.
  locked(me: Participant, now: number): boolean {
    const f = me.fighter;
    return !!f && (f.flight !== null || !canAct(f, now));
  }

  // Walking off the edge: the height the client sends decides (R4).
  fell(me: Participant, y: number, members: Participant[], now: number): Outbox | null {
    if (!armed(me) || y >= this.arena.koY) return null;
    return this.judged(this.knockOut(me, now, members), members, now);
  }

  // After an accepted move: outside the box nothing holds anyone up, so staying there past fallMaxMs is a fall too
  // (FR-005), run as an event even if the client goes quiet. A rejected move neither starts nor stops it (PR #95 review).
  walked(me: Participant, now: number): void {
    if (armed(me)) me.fighter.outsideAt = inArena(this.arena, me.pose.p) ? null : (me.fighter.outsideAt ?? now);
  }

  // Out of the arena by the exit or a disconnect: eliminated from a running match (spec Edge Cases).
  leave(me: Participant, members: Participant[], now: number): Outbox {
    const player = playing(this.match, me.peerId);
    if (!player) return none;
    [player.stocks, player.out] = [0, now];
    this.matchDirty = true;
    return this.judged(everyone(members, this.running(now)), members, now);
  }

  handle(me: Participant, msg: BrawlMessage, members: Participant[], now: number): Outbox {
    if (!armed(me) || me.fighter.knockedOutAt !== null) return none;
    const f = me.fighter;
    // 005 FR-016, R5: the inputs no other screen sees otherwise, once per accepted change
    const stance = (st: Extract<ServerMessage, { t: 'stance' }>['s']) => everyone(members, { t: 'stance', peerId: me.peerId, s: st, at: now });
    if (msg.t === 'hold') return holdSmash(f, now) ? stance('charge') : none;
    else if (msg.t === 'guard') {
      const was = f.guarding;
      setGuard(f, msg.on, now);
      return was === msg.on ? none : stance(msg.on ? 'guard' : 'guard_off');
    } else if (msg.t === 'roll') return tryRoll(f, now, this.tuning) ? stance('roll') : none;
    // Until 006 Phase 2 the server picks no move from the direction and has no special (tasks Phase 1 checkpoint).
    // shortcut: special (dash, quake, burst, guard cancel) is 006 Phase 7·8; until then it is ignored like a refused skill.
    else if (msg.t === 'skill') return msg.k === 'special' ? none : this.swing(me, msg.k, msg.d ?? 'none', msg.nonce, members, now);
    else if (msg.t === 'block') return this.block(me, msg, members, now);
    else if (msg.t === 'match_start') return this.start(members, now);
    else if (msg.t === 'air') return this.air(me, msg.k, members, now);
    return none;
  }

  record(): ArenaRecord {
    const blocks = this.view([]).blocks;
    return this.match ? { blocks, match: this.match } : { blocks };
  }

  // The stored diff and match after a wake (R6).
  restore({ blocks, match }: ArenaRecord): void {
    for (const [cell, kind, hp] of blocks) this.changed.set(cellKey(cell), kind ? { cell, kind, hp } : null);
    this.grid = buildGrid(this.arena, this.changed);
    this.match = match ?? null;
  }

  // FR-040, R10: back to the default arena; everyone in the arena stands at a start at 0%.
  reset(members: Participant[], now: number): Outbox {
    this.changed.clear();
    this.grid = buildGrid(this.arena, this.changed);
    this.dirty = true;
    const fighters = members.filter(armed);
    const send = [...this.cancel(members, now).send, ...everyone(members, { t: 'arena_reset', at: now }).send];
    fighters.forEach((p, i) => {
      p.fighter = newFighter(now, this.tuning);
      const at = startPoint(this.arena, i);
      [p.pose, p.lastMoveAt] = [{ p: at, r: 0, a: 'idle' }, now];
      send.push(...everyone(members, { t: 'respawned', peerId: p.peerId, p: at, at: now }).send);
    });
    return { send };
  }

  // A match ends without a result when the arena is reset or the theme sends everyone to the peace zone.
  cancel(members: Participant[], now: number): Outbox {
    if (!this.match) return none;
    [this.match, this.matchDirty] = [null, true];
    return everyone(members, { t: 'match', state: 'cancelled', at: now });
  }

  nextEventAt(members: Participant[]): number | null {
    const times = [...members.filter(armed).flatMap((p) => this.eventAt(p.fighter) ?? []), ...(this.match ? [this.match.endsAt] : [])];
    return times.length ? Math.min(...times) : null;
  }

  // Every event due by now, in time order (R2). The events of one ms are one server judgement: the match is checked after
  // all of them, so fighters knocked out together are eliminated together (FR-027).
  runEvents(members: Participant[], now: number): Outbox {
    const send: Outbox['send'] = [];
    const msOf = (p: Participant) => (armed(p) ? Math.round(this.eventAt(p.fighter) ?? Infinity) : Infinity);
    for (;;) {
      const at = this.nextEventAt(members);
      if (at === null || at > now) return { send };
      const ms = Math.round(at);
      // Checked again per fighter: one event (a broken wall) can move another fighter's.
      for (const p of members.filter((o) => msOf(o) === ms)) if (msOf(p) === ms) send.push(...this.runEvent(p as Armed, members).send);
      send.push(...this.judged(none, members, ms).send);
    }
  }

  view(members: Participant[]): ArenaView {
    return {
      blocks: [...this.changed].map(([key, b]) => (b ? [b.cell, b.kind, b.hp] : [key.split(',').map(Number) as Cell, null, 0])),
      fighters: members
        .filter(armed)
        .map((p) => ({ peerId: p.peerId, damage: Math.round(p.fighter.damage), launch: p.fighter.flight, stocks: playing(this.match, p.peerId)?.stocks ?? null, gauge: Math.round(p.fighter.gauge) })),
      match: this.match && this.running(this.match.startedAt),
    };
  }

  // FR-025: from the arena (handle() only sees fighters), two or more there, no match yet; everyone there plays from 0%.
  private start(members: Participant[], now: number): Outbox {
    const fighters = members.filter(armed);
    if (this.match || fighters.length < 2) return none;
    [this.match, this.matchDirty] = [startMatch(fighters.map((p) => p.peerId), now, this.tuning), true];
    for (const p of fighters) p.fighter.damage = 0;
    return everyone(members, this.running(now));
  }

  private running(at: number): Extract<ServerMessage, { t: 'match'; state: 'running' }> {
    const m = this.match!;
    return { t: 'match', state: 'running', endsAt: m.endsAt, players: m.players.map(({ peerId, stocks }) => ({ peerId, stocks })), at };
  }

  // After a judgement: one or nobody left, or the time is up, ends the match with the ranks, everyone back to 0% (FR-027).
  private judged(out: Outbox, members: Participant[], now: number): Outbox {
    const m = this.match;
    if (!m || !isOver(m, now)) return out;
    const fighters = members.filter(armed);
    const damageOf = (id: string) => fighters.find((p) => p.peerId === id)?.fighter.damage ?? 0;
    const ended = everyone(members, { t: 'match', state: 'ended', ranks: ranks(m, damageOf), at: now });
    for (const p of fighters) p.fighter.damage = 0;
    [this.match, this.matchDirty] = [null, true];
    return { send: [...out.send, ...ended.send] };
  }

  private flight(launch: Launch): Flight {
    let f = this.flights.get(launch);
    if (!f) this.flights.set(launch, (f = simulate(launch, this.grid, this.arena, this.tuning)));
    return f;
  }

  private position(p: Participant, now: number): Vec3 {
    const launch = p.fighter?.flight;
    return launch ? positionAt(this.flight(launch), launch, now, this.tuning) : p.pose.p;
  }

  private eventAt(f: Fighter): number | null {
    if (f.flight) return this.flight(f.flight).end.t;
    if (f.knockedOutAt !== null) return f.knockedOutAt + this.tuning.respawnMs;
    return f.outsideAt ? f.outsideAt + this.tuning.fallMaxMs : null;
  }

  private runEvent(me: Armed, members: Participant[]): Outbox {
    const f = me.fighter;
    if (!f.flight) return f.knockedOutAt !== null ? this.respawn(me, members) : this.knockOut(me, f.outsideAt! + this.tuning.fallMaxMs, members);
    const end = this.flight(f.flight).end;
    const at = Math.round(end.t);
    if (end.kind === 'ko') return this.knockOut(me, at, members);
    if (end.kind === 'wall') {
      const cell = end.cell!;
      const kind = this.grid.get(cellKey(cell))?.kind ?? 'dirt';
      const launch = f.flight!;
      const r = hitWall(launch, end, kind, f.guardPressedAt, f.damage, this.tuning);
      if (r.result === 'tech') {
        [f.flight, f.stunUntil, f.combo] = [null, at, cutStun(f.combo, at)];
        return this.stand(me, end.p, 'tech', at, members);
      }
      f.damage = r.damage;
      f.flight = r.launch;
      const wall = { result: r.result, damage: Math.round(r.damage), cell };
      const send = everyone(members, { t: 'launch', peerId: me.peerId, at, launch: r.launch!, wall }).send;
      // Broken through: the block is gone (no block message, websocket.md), and other flights through it change.
      if (r.result === 'break') send.push(...this.changedAt(cell, () => removeBlock(this.arena, this.changed, this.grid, cell), members, at, me).send);
      return { send };
    }
    const bounce = this.bounce(me, end.p, at, members);
    if (bounce) return bounce;
    f.flight = null;
    return this.stand(me, end.p, 'land', at, members);
  }

  // FR-009: a spiked flight that comes down on a block top bounces up once per combo window (no break check, no extra damage):
  // v = [vx, −vy × wall.bounce, vz], s × wall.bounce, the gravity scale kept. A guard pressed within the tech window stands instead.
  private bounce(me: Armed, p: Vec3, at: number, members: Participant[]): Outbox | null {
    const f = me.fighter;
    const t = this.tuning;
    const launch = f.flight!;
    const b = comboBounce(f.combo, t);
    if (!b.bounced) return null;
    if (f.guardPressedAt !== null && f.guardPressedAt <= at && at - f.guardPressedAt <= t.wall.techWindowMs) {
      [f.flight, f.stunUntil, f.combo] = [null, at, cutStun(f.combo, at)];
      return this.stand(me, p, 'tech', at, members);
    }
    const [vx, vy, vz] = this.flight(launch).vels.at(-1)!;
    const v = [vx, -vy * t.wall.bounce, vz].map((x) => roundTo(x, t.precision.v) + 0) as Vec3;
    const p0 = p.map((x) => roundTo(x, t.precision.p)) as Vec3;
    f.combo = { ...b.c, spiked: false };
    f.flight = { t: at, p: p0, v, s: roundTo(launch.s * t.wall.bounce, t.precision.v), cause: 'bounce', ...(launch.g !== undefined && { g: launch.g }) };
    return everyone(members, { t: 'launch', peerId: me.peerId, at, launch: f.flight });
  }

  private stand(me: Armed, p: Vec3, end: 'land' | 'tech', at: number, members: Participant[]): Outbox {
    [me.pose, me.lastMoveAt] = [{ ...me.pose, p, a: 'idle' }, at];
    [me.fighter.airJumps, me.fighter.airRecovers] = [this.tuning.air.jumps, this.tuning.air.recovers];
    // Standing up ends a crouch, like pose.a above: a held crouch comes back with the screen's next move (PR #122 review).
    me.fighter.crouching = false;
    // Every flight ends here (a land or a tech), so a spike left on a teched flight bounces no later flight (PR #140 review).
    me.fighter.combo = { ...me.fighter.combo, spiked: false };
    return everyone(members, { t: 'landed', peerId: me.peerId, p, end, at });
  }

  // FR-015~017, FR-034: in the arena, the cell in front at one of three heights; place only on an empty cell.
  private block(me: Armed, msg: BlockMsg, members: Participant[], now: number): Outbox {
    const from = this.position(me, now);
    if (!inArena(this.arena, from)) return none;
    const cell = targetCell(this.arena, from, me.pose.r, msg.h);
    if (msg.op === 'place') {
      const bodies = members.filter(armed).filter((o) => o.fighter.knockedOutAt === null).map((o) => this.position(o, now));
      if (!canPlace(this.arena, this.grid, cell, bodies)) return none;
      let placed: Block | undefined;
      const relaunched = this.changedAt(cell, () => (placed = placeBlock(this.arena, this.changed, this.grid, cell, msg.kind, this.tuning)), members, now);
      return { send: [...everyone(members, { t: 'block', cell, kind: placed!.kind, hp: placed!.hp, at: now }).send, ...relaunched.send] };
    }
    if (!this.grid.has(cellKey(cell))) return none;
    let hit: ReturnType<typeof hitBlock> = null;
    const change = () => (hit = hitBlock(this.arena, this.changed, this.grid, cell));
    // Only a block that goes away changes a path; a lost hp point does not.
    const relaunched = this.grid.get(cellKey(cell))!.hp > 1 ? (change(), none) : this.changedAt(cell, change, members, now);
    this.dirty = true;
    return { send: [...everyone(members, { t: 'block', ...hit!, at: now }).send, ...relaunched.send] };
  }

  // Where a flight is now and how fast it goes, rounded as a launch start (R3).
  private here(l: Launch, now: number): Pick<Launch, 'p' | 'v'> {
    const t = this.tuning;
    const { points, vels } = this.flight(l);
    const i = Math.min(vels.length - 1, Math.max(0, Math.round((now - l.t) / t.stepMs)));
    return { p: points[i].map((v) => roundTo(v, t.precision.p)) as Vec3, v: vels[i].map((v) => roundTo(v, t.precision.v) + 0) as Vec3 };
  }

  // FR-029: once each before landing, while flying out of hitstun: a new launch upward, the sideways speed kept (data-model).
  private air(me: Armed, k: 'jump' | 'recover', members: Participant[], now: number): Outbox {
    const f = me.fighter;
    const l = f.flight;
    // A chase whose target already landed falls back to the normal air jump, so the press still does something (PR #140 review).
    if (k === 'jump' && now <= f.chaseUntil && f.airJumps && canAct(f, now)) {
      const chased = this.chase(me, members, now);
      if (chased !== none) return chased;
    }
    if (!l || !canAct(f, now) || now <= l.t || !(k === 'jump' ? f.airJumps : f.airRecovers)) return none;
    if (k === 'jump') f.airJumps--;
    else f.airRecovers--;
    const { p, v } = this.here(l, now);
    const up = k === 'jump' ? this.tuning.air.jumpSpeed : this.tuning.air.recoverSpeed;
    // A jump of one's own is no spiked flight: its landing does not bounce.
    f.combo = { ...f.combo, spiked: false };
    f.flight = { t: now, p, v: [v[0], up, v[2]], s: l.s, cause: k === 'jump' ? 'air' : 'recover' };
    return everyone(members, { t: 'launch', peerId: me.peerId, at: now, launch: f.flight });
  }

  // FR-007, R6: the chase jump, from the ground too: aimed at where the one launched will be leadMs later, stopping
  // chase.standoff short of them on the level (so they are in front, in reach): v = (P − p) / T + [0, gravity × T / 2, 0]
  // (T = leadMs), so the jump arrives there. It uses the air jump.
  private chase(me: Armed, members: Participant[], now: number): Outbox {
    const f = me.fighter;
    const t = this.tuning;
    const target = members.filter(armed).find((o) => o.peerId === f.chaseTarget);
    [f.chaseUntil, f.chaseTarget] = [0, null];
    if (!target?.fighter.flight) return none;
    f.airJumps--;
    const T = t.chase.leadMs / t.msPerSec;
    const p = this.position(me, now).map((x) => roundTo(x, t.precision.p)) as Vec3;
    const P = this.position(target, now + t.chase.leadMs);
    const flat = Math.hypot(P[0] - p[0], P[2] - p[2]);
    const k = flat > t.chase.standoff ? (flat - t.chase.standoff) / flat : 0;
    const aim: Vec3 = [p[0] + (P[0] - p[0]) * k, P[1], p[2] + (P[2] - p[2]) * k];
    const v = aim.map((x, i) => roundTo((x - p[i]) / T + (i === 1 ? (t.gravity * T) / 2 : 0), t.precision.v) + 0) as Vec3;
    f.combo = { ...f.combo, spiked: false };
    f.flight = { t: now, p, v, s: 0, cause: 'chase' };
    return everyone(members, { t: 'launch', peerId: me.peerId, at: now, launch: f.flight });
  }

  // Applies a change at cell, then relaunches every flight (but skip's) whose rest goes through it, from where it is now.
  private changedAt(cell: Cell, change: () => void, members: Participant[], now: number, skip?: Participant): Outbox {
    const t = this.tuning;
    const hit = members.filter(armed).filter((o) => {
      const l = o !== skip && o.fighter.flight;
      return l && crosses(this.arena, this.flight(l), Math.round((now - l.t) / t.stepMs), cell);
    });
    change();
    this.dirty = true;
    const send: Outbox['send'] = [];
    for (const o of hit) {
      const l = o.fighter.flight!;
      const launch: Launch = now <= l.t ? { ...l, cause: 'block' } : { t: now, ...this.here(l, now), s: l.s, cause: 'block', ...(l.g !== undefined && { g: l.g }) };
      o.fighter.flight = launch;
      send.push(...everyone(members, { t: 'launch', peerId: o.peerId, at: now, launch }).send);
    }
    return { send };
  }

  // In a match each knock-out costs a stock; the last one eliminates to the peace-zone spawn, no respawn (FR-026).
  private knockOut(me: Armed, at: number, members: Participant[]): Outbox {
    [me.fighter.flight, me.fighter.knockedOutAt, me.fighter.outsideAt] = [null, at, null];
    const player = playing(this.match, me.peerId);
    if (player) [player.stocks, this.matchDirty] = [player.stocks - 1, true];
    const out = player?.stocks === 0;
    if (out) {
      player.out = at;
      delete (me as Participant).fighter;
      [me.pose, me.lastMoveAt] = [{ p: this.spawn(), r: 0, a: 'idle' }, at];
    }
    return everyone(members, { t: 'knocked_out', peerId: me.peerId, respawnAt: at + this.tuning.respawnMs, stocks: player?.stocks ?? null, out, at });
  }

  private respawn(me: Armed, members: Participant[]): Outbox {
    const at = me.fighter.knockedOutAt! + this.tuning.respawnMs;
    const standing = members.filter((o) => o !== me && armed(o) && o.fighter.knockedOutAt === null).length;
    const p = startPoint(this.arena, standing);
    me.fighter = newFighter(at, this.tuning);
    [me.pose, me.lastMoveAt] = [{ p, r: 0, a: 'idle' }, at];
    return everyone(members, { t: 'respawned', peerId: me.peerId, p, at });
  }

  // In the air: not on a block top now (006 R6), whatever the client's move.a says.
  private airborne(p: Participant, now: number): boolean {
    return !onGround(this.arena, this.grid, this.position(p, now));
  }

  // 006 T014: button + direction → move → allowed → area → posture → resolveHit → comboHit → gauge (data-model, contracts swing).
  private swing(me: Armed, k: 'jab' | 'smash' | 'throw', d: Dir, nonce: string | undefined, members: Participant[], now: number): Outbox {
    const t = this.tuning;
    const meAir = this.airborne(me, now);
    const used = trySkill(me.fighter, k, d, meAir, now, t);
    if (!used) return none;
    const from = this.position(me, now);
    // The peace zone (FR-013) is everywhere outside the arena box, whatever state a fighter carries.
    if (!inArena(this.arena, from)) return none;
    const skill = t.skills[used.id];
    const facing = facingDir(me.pose.r);
    const targets = members
      .filter(armed)
      .filter((o) => o !== me && o.fighter.knockedOutAt === null && now >= o.fighter.invulnUntil)
      .map((o) => ({ o, at: this.position(o, now), air: this.airborne(o, now) }))
      .filter(({ at }) => inArena(this.arena, at))
      .filter(({ at, air }) => inArea(skill.area, from, me.pose.r, at, skill.reach, !air, t))
      .sort((a, b) => dist(from, a.at) - dist(from, b.at))
      .slice(0, used.id === 'throw' ? 1 : undefined);
    const dir = used.id === 'throw' ? (unit(me.fighter.inputDir) ?? facing) : facing;
    const hits: Hit[] = [];
    for (const { o, at, air } of targets) {
      const of = o.fighter;
      const outcome = postureResult(skill.height, postureOf(of, now, facesFront(at, o.pose.r, from, t), air));
      if (outcome === 'miss') continue;
      const guarded = outcome === 'block';
      const inWindow = now < of.combo.until;
      const r = resolveHit({ before: of.damage, skill: used.id, chargeMs: used.chargeMs, guarded }, t);
      const s = roundTo(r.strength, t.precision.v);
      const c = comboHit(
        of.combo,
        { guarded, combo: skill.combo === true, hitstopMs: r.hitstopMs, stunMs: r.hitstunMs, airborne: air, launcher: LAUNCHERS.includes(used.id), spike: used.id === 'spike' },
        now,
        t,
      );
      const angle = c.relaunch ? t.combo.relaunchAngleDeg : skill.angleDeg;
      const launch: Launch = {
        t: now + r.hitstopMs,
        p: at.map((v) => roundTo(v, t.precision.p)) as Vec3,
        v: steer(launchVector(angle, dir, s * chainSpeedScale(used.id, inWindow && !guarded, t), t), of.inputDir, t),
        s,
        cause: 'hit',
        ...(c.g !== undefined && { g: c.g }),
      };
      // FR-017: the % dealt, blocked % included.
      const dealt = r.damage - of.damage;
      takeHit(of, { damage: r.damage, hitstunMs: c.stunMs }, launch, now);
      of.combo = c.c;
      if (c.invulnUntil !== null) of.invulnUntil = c.invulnUntil;
      me.fighter.gauge = Math.min(t.gauge.max, me.fighter.gauge + dealt * t.gauge.perDealt);
      of.gauge = Math.min(t.gauge.max, of.gauge + dealt * t.gauge.perTaken);
      // FR-007: a launcher that really launched opens the chase for the one who hit.
      if (!guarded && !c.relaunch && LAUNCHERS.includes(used.id)) [me.fighter.chaseUntil, me.fighter.chaseTarget] = [now + t.chase.windowMs, o.peerId];
      const real = guarded ? 0 : c.c.real;
      hits.push({ peerId: o.peerId, damage: Math.round(r.damage), guarded, hitstopMs: r.hitstopMs, height: skill.height, stunMs: c.stunMs, real, gauge: Math.round(of.gauge), launch });
    }
    const hitstopMs = Math.max(0, ...hits.map((h) => h.hitstopMs));
    const readyAt = commitSkill(me.fighter, used, now, hitstopMs, t);
    const swing: ServerMessage = {
      t: 'swing',
      peerId: me.peerId,
      k,
      move: used.id,
      ...(used.step && { step: used.step }),
      at: now,
      hitstopMs,
      readyAt,
      gauge: Math.round(me.fighter.gauge),
      hits,
    };
    return { send: members.map((p) => ({ to: p.peerId, msg: p === me && nonce !== undefined ? { ...swing, nonce } : swing })) };
  }
}

// FR-007: the moves that launch once per window.
const LAUNCHERS: readonly MoveId[] = ['rise', 'launcher', 'airLauncher'];

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function unit(d: [number, number] | null): [number, number] | null {
  const n = d && Math.hypot(d[0], d[1]);
  return d && n ? [d[0] / n, d[1] / n] : null;
}
