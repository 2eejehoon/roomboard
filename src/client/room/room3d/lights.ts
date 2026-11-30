// 007 FR-013·013a, research R4: what is drawn, and the sun's one shadow map: its settings in one place (bias and normalBias get tuned again on
// 005's character model, tasks T050), fitted to where I am: the room, or the arena and the edge around it.
import type { Arena } from '../../../core/brawl/arena.ts';
import type { Bounds, Vec3 } from '../../../core/themes.ts';

export const SHADOW = { mapSize: { touch: 1024, pointer: 2048 }, bias: -0.0005, normalBias: 0.03, margin: 2 } as const;

// The room's bounds, or the arena's from its floor up (nothing below the floor takes a shadow) with the margin around it.
export function shadowArea(room: Bounds, arena: Arena | null): Bounds {
  if (!arena) return room;
  const { min, max } = arena.bounds;
  const m = SHADOW.margin;
  return { min: [min[0] - m, arena.origin[1], min[2] - m], max: [max[0] + m, max[1], max[2] + m] };
}

// An orthographic shadow camera looking along the sun's direction at the area's centre, wide and deep enough for all of it.
export function fitShadow({ min, max }: Bounds, direction: Vec3): { target: Vec3; position: Vec3; half: number; far: number } {
  const target = [0, 1, 2].map((i) => (min[i]! + max[i]!) / 2) as Vec3;
  const half = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  const n = Math.hypot(...direction);
  const position = target.map((v, i) => v - (direction[i]! / n) * half * 2) as Vec3;
  return { target, position, half, far: half * 4 };
}

// Which part of the scene is drawn (research R4): where I am, plus the arena from the room while a match runs, for the
// knocked-out who watch from the room (004 FR-026). The part not drawn keeps its colliders.
export const drawn = (inArena: boolean, matchRunning: boolean) => ({ room: !inArena, arena: inArena || matchRunning });
