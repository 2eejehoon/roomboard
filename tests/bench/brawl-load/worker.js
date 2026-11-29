// 004 plan measurement (research.md R1): a stand-in room DO with the brawl load the plan designs, not the real code.
// 006 plan (specs/006-skills-combos/research.md R1): a skill with `d` runs the 006 judgement instead: the move table, the
// posture table (FR-013, crouch rides on move.a), line or wide reach (FR-014), the combo window, decay N and real hits with
// re-trap protection (FR-010·011), the gauge (FR-017) and the larger hits payload.
// It mirrors room-do.ts deliver() (JSON.stringify and send() per recipient) and the planned judgment: reach check over the
// channel, FR-002 knockback, a fixed-step trajectory against a block grid, and one alarm for the next event instant.
/* global WebSocketPair */
import { DurableObject } from 'cloudflare:workers';
import { z } from 'zod';

// Provisional values for the bench only; the real ones live in the tuning table (FR-030).
const T = { dt: 1 / 60, gravity: 20, speedPerStrength: 0.6, reach: 1.6, ko: -10, wallBounce: 0.5, breakDirt: 3, breakStone: 10, maxSteps: 600 };
const SKILLS = {
  jab: { dmg: 3, base: 1, growth: 0.1, angle: 0, cooldownMs: 300 },
  smash: { dmg: 22, base: 6, growth: 1.2, angle: 35, cooldownMs: 800 },
  throw: { dmg: 10, base: 5, growth: 0.9, angle: 45, cooldownMs: 600 },
};
// Parsed like protocol.ts parseClientMessage, so validation cost is in the numbers.
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const clientMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('move'), p: vec3, r: z.number(), a: z.enum(['idle', 'walk', 'run', 'jump', 'crouch']) }),
  z.object({ t: z.literal('skill'), id: z.string().max(32), k: z.enum(['jab', 'smash', 'throw', 'special']), c: z.number().min(0).max(1), d: z.enum(['none', 'fwd', 'back', 'up', 'down']).optional() }),
  z.object({ t: z.literal('guard'), on: z.boolean() }),
]);
// 006: [button][dir] -> move. h: high | mid | low | grab; wide: FR-014; combo: FR-010.
const M6 = {
  jab: { none: 'jab', down: 'lowKick' }, smash: { none: 'smash', up: 'launcher', down: 'sweep' }, throw: { none: 'throw' }, special: { none: 'dash', up: 'quake' },
};
const S6 = {
  jab: { h: 'high', dmg: 3, base: 1, growth: 0.1, angle: 0, cooldownMs: 350, combo: true, tier: 0 },
  lowKick: { h: 'low', dmg: 4, base: 1.5, growth: 0.2, angle: 0, cooldownMs: 350, combo: true, tier: 0 },
  smash: { h: 'mid', dmg: 12, base: 6, growth: 1.2, angle: 35, cooldownMs: 800, combo: false, tier: 1 },
  launcher: { h: 'mid', dmg: 8, base: 5, growth: 0.6, angle: 85, cooldownMs: 800, combo: true, tier: 1 },
  sweep: { h: 'low', dmg: 9, base: 4, growth: 0.7, angle: 15, cooldownMs: 800, combo: false, tier: 1, wide: true },
  throw: { h: 'grab', dmg: 10, base: 5, growth: 0.9, angle: 45, cooldownMs: 600, combo: false, tier: 1 },
  dash: { h: 'mid', dmg: 14, base: 7, growth: 1.1, angle: 30, cooldownMs: 800, combo: true, tier: 2, cost: 100, reach: 3.2 },
  quake: { h: 'low', dmg: 20, base: 9, growth: 1.3, angle: 60, cooldownMs: 800, combo: true, tier: 3, cost: 300, wide: true, around: true, reach: 2 },
};
// FR-013: [posture][height] -> hit | block | whiff
const POSTURE = {
  stand: { high: 'hit', mid: 'hit', low: 'hit', grab: 'hit' }, guard: { high: 'block', mid: 'block', low: 'hit', grab: 'hit' },
  crouch: { high: 'whiff', mid: 'hit', low: 'hit', grab: 'whiff' }, crouchGuard: { high: 'whiff', mid: 'hit', low: 'block', grab: 'whiff' },
};
const C = { stunMax: 600, decay: 0.9, maxHits: 8, breakInvuln: 500, protect: 1000, protectStartN: 6, lineHalf: 0.5, cancelMs: 150 };
const W = 32, H = 16, D = 32; // grid cells; cell (x,y,z) covers [x,x+1) etc.
const idx = (x, y, z) => (y * D + z) * W + x;

function defaultGrid() {
  const g = new Uint8Array(W * H * D); // 0 empty, 1 dirt, 2 stone
  for (let x = 4; x < 28; x++) for (let z = 4; z < 28; z++) g[idx(x, 0, z)] = 2;
  for (let x = 10; x < 14; x++) for (let y = 1; y < 4; y++) g[idx(x, y, 16)] = 1; // a dirt wall to hit
  return g;
}

function cell(g, p) {
  const [x, y, z] = p.map(Math.floor);
  if (x < 0 || y < 0 || z < 0 || x >= W || y >= H || z >= D) return 0;
  return g[idx(x, y, z)];
}

// Segments until land, KO or step cap; walls reflect or break (FR-019), each bounce starts a new segment.
function trajectory(g, start, dir, strength, t0) {
  const segs = [];
  let p = [...start], v = dir.map((d) => d * strength * T.speedPerStrength), s = strength, t = t0;
  for (let seg = 0; seg < 4; seg++) {
    segs.push({ t, p: [...p], v: [...v], s });
    let end = null;
    for (let i = 0; i < T.maxSteps && !end; i++) {
      const prev = p;
      v = [v[0], v[1] - T.gravity * T.dt, v[2]];
      p = [p[0] + v[0] * T.dt, p[1] + v[1] * T.dt, p[2] + v[2] * T.dt];
      t += T.dt * 1000;
      if (p[1] < T.ko) end = { kind: 'ko', t };
      const c = cell(g, p);
      if (!c) continue;
      if (v[1] < 0 && !cell(g, [p[0], prev[1], p[2]])) end = { kind: 'land', t, p: [p[0], Math.floor(p[1]) + 1, p[2]] };
      else if (s >= (c === 1 ? T.breakDirt : T.breakStone)) g[idx(...p.map(Math.floor))] = 0;
      else end = { kind: 'wall', t, p: prev };
    }
    if (!end || end.kind !== 'wall') return { segs, end: end ?? { kind: 'cap', t } };
    p = end.p;
    v = [-v[0] * T.wallBounce, v[1] * T.wallBounce, -v[2] * T.wallBounce];
    s *= T.wallBounce;
  }
  return { segs, end: { kind: 'cap', t } };
}

export class BenchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.peers = new Map(); // peerId -> { ws, p, r, dmg, cool: {}, flyUntil, events: [] }
    this.grid = defaultGrid();
    this.seq = 0;
  }

  async fetch(req) {
    // GET without upgrade: alarm and message counts, for the request budget (research R1).
    if (req.headers.get('Upgrade') !== 'websocket') return Response.json({ alarms: this.alarms ?? 0, messages: this.messages ?? 0 });
    const [client, server] = Object.values(new WebSocketPair());
    const peerId = `p_${++this.seq}`;
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ t: 'you', peerId })); // the client needs its id to follow its own landing and KO
    server.serializeAttachment({ peerId });
    // ?ch= puts the socket in a channel; one DO serves every channel of a room (001 research R6).
    const ch = new URL(req.url).searchParams.get('ch') ?? '1';
    this.peers.set(peerId, { ws: server, peerId, ch, p: [16, 1, 16], r: 0, dmg: 0, cool: {}, flyUntil: 0, lastMoveAt: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const me = this.peers.get(ws.deserializeAttachment().peerId);
    if (!me) return;
    this.messages = (this.messages ?? 0) + 1;
    const parsed = clientMessage.safeParse(JSON.parse(raw));
    if (!parsed.success) return;
    const msg = parsed.data;
    const now = Date.now();
    this.due(now);
    // room-do.ts onMessage() rewrites the sender's attachment on every message; the brawl adds fighter state to it.
    ws.serializeAttachment(this.attachment(me));
    if (msg.t === 'guard') return void (me.guard = msg.on);
    if (msg.t === 'move') {
      me.crouch = msg.a === 'crouch';
      if (now < me.flyUntil) return; // the server owns the pose while flying
      // The first move places the client (a stand-in for welcome's spawn); later ones are speed-checked.
      if (!me.placed) [me.placed, me.p, me.lastMoveAt] = [true, msg.p, now];
      const dist = Math.hypot(msg.p[0] - me.p[0], msg.p[1] - me.p[1], msg.p[2] - me.p[2]);
      if (dist > (8 * Math.max(0, now - me.lastMoveAt)) / 1000 + 0.5) return this.deliver([[me, { t: 'correction', p: me.p, r: me.r }]]);
      me.p = msg.p; me.r = msg.r; me.lastMoveAt = now;
      return this.deliver(this.others(me).map((o) => [o, { t: 'peer_moved', peerId: me.peerId, p: me.p, r: me.r, a: msg.a }]));
    }
    await this.persist(now);
    if (msg.t === 'skill') return msg.d ? this.skill6(me, msg, now) : this.skill(me, msg, now);
  }

  async skill(me, msg, now) {
    const sk = SKILLS[msg.k];
    if (!sk || now < (me.cool[msg.k] ?? 0) || now < me.flyUntil) return this.deliver([[me, { t: 'skill_result', id: msg.id, ok: false }]]);
    me.cool[msg.k] = now + sk.cooldownMs;
    const face = [Math.sin(me.r), Math.cos(me.r)];
    const hits = [];
    let next = Infinity;
    for (const o of this.others(me)) {
      const dx = o.p[0] - me.p[0], dz = o.p[2] - me.p[2], dist = Math.hypot(dx, dz);
      if (dist > T.reach || now < o.flyUntil || (dist > 0 && (dx * face[0] + dz * face[1]) / dist < 0.5)) continue;
      o.dmg = Math.min(999, o.dmg + sk.dmg);
      const strength = sk.base + o.dmg * sk.growth; // FR-002 with weight 100
      const a = (sk.angle * Math.PI) / 180;
      const dir = [face[0] * Math.cos(a), Math.sin(a), face[1] * Math.cos(a)];
      const hitstop = Math.min(150, 30 + strength * 4);
      const { segs, end } = trajectory(this.grid, o.p, dir, strength, now + hitstop);
      o.flyUntil = end.t;
      o.end = end;
      next = Math.min(next, end.t);
      o.ws.serializeAttachment(this.attachment(o)); // research R6: fighter state lives in the attachment
      hits.push({ peerId: o.peerId, dmg: o.dmg, hitstop, segs, end: end.kind });
    }
    const out = this.others(me).map((o) => [o, { t: 'skill', id: msg.id, peerId: me.peerId, k: msg.k, hits }]);
    out.push([me, { t: 'skill_result', id: msg.id, ok: true, hits }]);
    this.deliver(out);
    if (next < Infinity) await this.schedule(next);
  }

  // 006: as skill(), plus the move table, posture, line/wide, combo window and gauge.
  async skill6(me, msg, now) {
    const id = M6[msg.k][msg.d] ?? M6[msg.k].none;
    const sk = S6[id];
    const cancel = me.cancel && now <= me.cancel.until && sk.tier >= me.cancel.tier;
    if (now < me.flyUntil || (!cancel && now < (me.cool[id] ?? 0)) || (me.gauge ?? 0) < (sk.cost ?? 0)) return this.deliver([[me, { t: 'skill_result', id: msg.id, ok: false }]]);
    me.gauge = (me.gauge ?? 0) - (sk.cost ?? 0);
    me.cool[id] = now + sk.cooldownMs;
    const face = [Math.sin(me.r), Math.cos(me.r)];
    const hits = [];
    let next = Infinity, hitstopMax = 0;
    for (const o of this.others(me)) {
      const dx = o.p[0] - me.p[0], dz = o.p[2] - me.p[2], dist = Math.hypot(dx, dz);
      const along = dx * face[0] + dz * face[1], across = Math.abs(dx * face[1] - dz * face[0]);
      const inside = sk.around ? true : sk.wide ? along >= 0 : along >= 0 && across <= C.lineHalf;
      if (dist > (sk.reach ?? T.reach) || !inside || now < o.flyUntil || now < (o.invulnUntil ?? 0)) continue;
      const result = POSTURE[o.crouch ? (o.guard ? 'crouchGuard' : 'crouch') : o.guard ? 'guard' : 'stand'][sk.h];
      if (result === 'whiff') continue;
      const guarded = result === 'block';
      const dealt = sk.dmg * (guarded ? 0.2 : 1);
      o.dmg = Math.min(999, o.dmg + dealt);
      const strength = (sk.base + o.dmg * sk.growth) * (guarded ? 0.2 : 1);
      const hitstop = Math.min(150, 30 + strength * 4) + (cancel ? 30 : 0);
      let stun = Math.min(300, strength * 40);
      const cb = (o.combo ??= { n: 0, real: 0, until: 0, closedAt: -Infinity, capped: false });
      if (!guarded) {
        if (now < cb.until) [cb.n, cb.real] = [cb.n + 1, cb.real + 1];
        else [cb.n, cb.real] = [now - cb.closedAt < C.protect ? (cb.capped ? C.protectStartN : cb.n + 1) : 1, 1];
        const capped = cb.n >= C.maxHits;
        stun = capped ? hitstop : Math.max(hitstop, Math.round((sk.combo || cancel ? C.stunMax : stun) * C.decay ** (cb.n - 1)));
        cb.until = now + stun;
        cb.capped = capped;
        cb.closedAt = capped ? cb.until + C.breakInvuln : cb.until;
        if (capped) o.invulnUntil = cb.closedAt;
      }
      o.gauge = Math.min(300, (o.gauge ?? 0) + dealt * 3);
      me.gauge = Math.min(300, me.gauge + dealt * 2);
      hitstopMax = Math.max(hitstopMax, hitstop);
      const a = (sk.angle * Math.PI) / 180;
      const dir = [face[0] * Math.cos(a), Math.sin(a), face[1] * Math.cos(a)];
      const { segs, end } = trajectory(this.grid, o.p, dir, strength, now + hitstop);
      o.flyUntil = end.t;
      o.end = end;
      next = Math.min(next, end.t);
      o.ws.serializeAttachment(this.attachment(o));
      hits.push({ peerId: o.peerId, dmg: Math.round(o.dmg), result, h: sk.h, hitstop, stunMs: stun, real: cb.real, gauge: Math.round(o.gauge), g: 1, segs, end: end.kind });
    }
    me.cancel = hits.some((h) => h.result === 'hit') ? { tier: sk.tier, until: now + hitstopMax + C.cancelMs } : null;
    const out = this.others(me).map((o) => [o, { t: 'skill', id: msg.id, peerId: me.peerId, k: id, gauge: Math.round(me.gauge), hits }]);
    out.push([me, { t: 'skill_result', id: msg.id, ok: true, k: id, gauge: Math.round(me.gauge), hits }]);
    this.deliver(out);
    if (next < Infinity) await this.schedule(next);
  }

  // Events whose instant has passed: landing hands the pose back, KO respawns at the start point.
  due(now) {
    const out = [];
    for (const o of this.peers.values()) {
      if (!o.end || o.end.t > now) continue;
      const { kind, p } = o.end;
      o.end = null;
      if (kind === 'land') o.p = p;
      if (kind === 'ko') { o.p = [16, 1, 16]; o.dmg = 0; }
      out.push(...[...this.peers.values()].filter((r) => r.ch === o.ch).map((r) => [r, { t: kind === 'ko' ? 'knocked_out' : 'landed', peerId: o.peerId, p: o.p }]));
    }
    this.deliver(out);
  }

  async alarm() {
    this.alarms = (this.alarms ?? 0) + 1;
    this.due(Date.now());
    // research R2: re-arm for the next pending event so it fires without waiting for a message.
    const next = Math.min(...[...this.peers.values()].map((o) => o.end?.t ?? Infinity));
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
  }

  attachment(o) {
    return { peerId: o.peerId, ch: o.ch, p: o.p, r: o.r, fighter: { damage: o.dmg, cool: o.cool, flyUntil: o.flyUntil, end: o.end ?? null, gauge: o.gauge ?? 0, crouch: !!o.crouch, guard: !!o.guard, combo: o.combo ?? null, cancel: o.cancel ?? null, invulnUntil: o.invulnUntil ?? 0 } };
  }

  // research R6: arena:<channel> is written at most every 2 s (blocks) and at once for match events; here every 2 s per channel.
  async persist(now) {
    if (now - (this.persistedAt ?? 0) < 2000) return;
    this.persistedAt = now;
    const chans = new Set([...this.peers.values()].map((o) => o.ch));
    for (const ch of chans) await this.ctx.storage.put(`arena:${ch}`, { blocks: [...this.grid.subarray(0, 2048)], match: { stocks: [...this.peers.values()].filter((o) => o.ch === ch).map((o) => [o.peerId, 3]) } });
  }

  // As room-do.ts deliver(): one stringify and one send per recipient.
  deliver(out) {
    for (const [to, msg] of out) to.ws.send(JSON.stringify(msg));
  }

  others(me) {
    return [...this.peers.values()].filter((o) => o !== me && o.ch === me.ch);
  }

  async schedule(at) {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  webSocketClose(ws) {
    this.peers.delete(ws.deserializeAttachment().peerId);
  }
}

export default {
  fetch(req, env) {
    const name = new URL(req.url).pathname.slice(1) || 'room';
    return env.ROOM.get(env.ROOM.idFromName(name)).fetch(req);
  },
};
