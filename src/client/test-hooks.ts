// E2E-only state access (contracts/websocket.md "개발 빌드 전용 테스트 훅"). import.meta.env.DEV is false in production builds,
// so the whole branch and the hook name drop out of the bundle (npm run check:bundle).
import type { RoomSocket } from './net/room-socket.ts';
import type { RoomStore } from './state/room-store.ts';
import { feel, flightPosition } from './brawl/store.ts';

// SC-002 (T056): performance.now() of each frame that first shows my swing flash, pushed by the 3D scene in dev builds only.
export const swingsShown: number[] = [];
// 007 SC-006 (T033): every real-time light white at the same intensity, read by the 3D scene's lights in dev builds only.
export const lightsTest = { white: false };

export function installTestHooks(store: RoomStore, socket: RoomSocket): void {
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__roomboard = {
      state: store.getState,
      move: (p: [number, number, number], r: number) => socket.move(p, r, 'walk'),
      // 004: where a fighter is drawn now (null when not flying); damage, launches and blocks are in state().brawl.
      flight: (peerId: string) => flightPosition(store.getState().brawl, peerId, Date.now()),
      // US2: the hitstop end, trail and % colour this screen derives from the server values (FR-024).
      feel: (peerId: string) => feel(store.getState().brawl, peerId),
      swingsShown: () => swingsShown,
      // 007 scene budget: a block change shown on this screen only (as if the server sent it), to fill or change the arena.
      block: (cell: [number, number, number], kind: 'dirt' | 'stone' | null, hp: number) => store.apply({ t: 'block', cell, kind, hp, at: 0 }),
      whiteLights: (on: boolean) => void (lightsTest.white = on),
    };
  }
}
