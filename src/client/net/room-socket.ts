// Room WebSocket client (contracts/websocket.md): join, ping, reconnect with backoff, close codes, move throttle.
import { CLOSE, PROTOCOL_VERSION, serverMessageSchema } from '../../core/protocol.ts';
import type { BrawlMessage } from '../../core/brawl/brawl-session.ts';
import type { Pose } from '../../core/room-session.ts';
import type { Vec3 } from '../../core/themes.ts';
import type { RoomStore } from '../state/room-store.ts';

const PING_MS = 20_000;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 15_000];
const MOVE_INTERVAL_MS = 200; // at most 5 a second
// websocket.md close table: these mean a bug or a final state, so reconnecting would not help.
const FINAL = new Set<number>([CLOSE.normal, CLOSE.binary, CLOSE.tooLarge, CLOSE.roomDeleted, CLOSE.unsupportedVersion, CLOSE.badMessages]);
const round = (n: number) => Math.round(n * 100) / 100;

// roomGone: whether GET /api/rooms/:id now says 404 or 410 (websocket.md, after the close code table).
type Options = { url: string; deviceKey: string; store: RoomStore; WS?: typeof WebSocket; random?: () => number; roomGone?: () => Promise<boolean> };
// d: the held direction [x, z] (004 move.d, for the throw direction).
type Dir = [number, number];
// force: send even an unchanged pose (one the server may have dropped).
export type RoomSocket = { move(p: Vec3, r: number, a: Pose['a'], d?: Dir, force?: boolean): void; chat(text: string): void; brawl(msg: BrawlMessage): void; close(): void };

export function openRoomSocket({ url, deviceKey, store, WS = WebSocket, random = Math.random, roomGone }: Options): RoomSocket {
  let ws: WebSocket;
  let attempt = 0;
  let stopped = false;
  let ping: ReturnType<typeof setInterval> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  // Last pose sent (or the spawn from welcome), the pose waiting for the throttle, and when the last one went out.
  let sentKey = '';
  let pending: { p: Vec3; r: number; a: Pose['a']; d?: Dir } | null = null;
  let lastSentAt = -Infinity;
  let flush: ReturnType<typeof setTimeout> | undefined;
  let nonce = 0;

  const poseKey = (p: Vec3, r: number, a: string, d?: Dir) => JSON.stringify([p, r, a, d]);

  function connect() {
    let welcomed = false;
    ws = new WS(url);
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'join', v: PROTOCOL_VERSION, deviceKey }));
      ping = setInterval(() => ws.send('ping'), PING_MS);
    };
    ws.onmessage = (e: MessageEvent) => {
      if (e.data === 'pong') return;
      const parsed = serverMessageSchema.safeParse(JSON.parse(String(e.data)));
      if (!parsed.success) return;
      if (parsed.data.t === 'welcome') {
        attempt = 0;
        welcomed = true;
        sentKey = poseKey(parsed.data.spawn, 0, 'idle');
      }
      if (parsed.data.t === 'correction') sentKey = ''; // the server kept an older pose, so the rejected one is not a duplicate
      store.apply(parsed.data);
    };
    ws.onclose = async (e: CloseEvent) => {
      clearInterval(ping);
      clearTimeout(flush);
      flush = undefined; // move() schedules only while this is unset
      pending = null;
      if (stopped || FINAL.has(e.code)) return store.setConnection('closed', stopped ? null : e.code);
      store.setConnection('reconnecting');
      // A deleted room refuses the upgrade with 410, which reaches us only as 1006.
      const gone = !welcomed && roomGone !== undefined && (await roomGone().catch(() => false));
      if (stopped) return; // close() came during the check
      if (gone) return store.setConnection('closed', CLOSE.roomDeleted);
      const base = BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)];
      retry = setTimeout(connect, base * (0.8 + random() * 0.4));
    };
  }

  function send() {
    flush = undefined;
    if (!pending) return;
    const { p, r, a, d } = pending;
    pending = null;
    lastSentAt = Date.now();
    sentKey = poseKey(p, r, a, d);
    ws.send(JSON.stringify({ t: 'move', p, r, a, d }));
  }

  connect();
  return {
    move(p, r, a, d, force) {
      if (store.getState().connection !== 'open') return;
      // d stays unrounded: rounding [0.707, 0.707] up would make it longer than 1, which the server rejects.
      const pose = { p: p.map(round) as Vec3, r: round(r), a, ...(d && { d }) };
      store.moveSelf(pose.p, pose.r, a);
      if (!force && poseKey(pose.p, pose.r, a, pose.d) === sentKey) {
        pending = null;
        return;
      }
      pending = pose;
      flush ??= setTimeout(send, Math.max(0, lastSentAt + MOVE_INTERVAL_MS - Date.now()));
    },
    brawl(msg) {
      if (store.getState().connection === 'open') ws.send(JSON.stringify(msg));
    },
    chat(text) {
      if (store.getState().connection === 'open') ws.send(JSON.stringify({ t: 'chat', text, nonce: `c-${++nonce}` }));
    },
    close() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      clearTimeout(flush);
      // The browser fires onclose later; by then a remount may share this store with a newer socket.
      ws.onopen = ws.onmessage = ws.onclose = null;
      ws.close(CLOSE.normal);
      store.setConnection('closed'); // also when the close lands between retries, where no close event follows
    },
  };
}
