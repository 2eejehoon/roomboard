import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { THEME_IDS, THEMES, type Bounds } from '../../src/core/themes.ts';
import { makeArena } from '../../src/core/brawl/arena.ts';
import { TUNING } from '../../src/core/brawl/tuning.ts';
import { drawn, fitShadow, SHADOW, shadowArea } from '../../src/client/room/room3d/lights.ts';

// 007 FR-013, research R4: the sun's one shadow map covers where I am, the room or the arena, and not the other.
const ARENA = makeArena(TUNING);
const corners = ({ min, max }: Bounds) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]));
const contains = (outer: Bounds, inner: Bounds, axes = [0, 2]) => axes.every((i) => outer.min[i]! <= inner.min[i]! && outer.max[i]! >= inner.max[i]!);

describe.each(THEME_IDS)('%s shadow', (id) => {
  const { bounds, look } = THEMES[id];
  it.each([false, true])('in the arena %s: every corner of the area is inside the shadow camera', (inArena) => {
    const area = shadowArea(bounds, inArena ? ARENA : null);
    const fit = fitShadow(area, look.sun.direction);
    const camera = new OrthographicCamera(-fit.half, fit.half, fit.half, -fit.half, 0.5, fit.far);
    camera.position.set(...fit.position);
    camera.lookAt(...fit.target);
    camera.updateMatrixWorld();
    for (const c of corners(area)) {
      const p = c.project(camera);
      expect([p.x, p.y, p.z].every((v) => v >= -1 && v <= 1), `${c.toArray()} → ${p.toArray()}`).toBe(true);
    }
  });

  it('the room area holds the theme bounds and none of the arena; the arena area holds the arena and its edge', () => {
    const room = shadowArea(bounds, null);
    const arena = shadowArea(bounds, ARENA);
    expect(contains(room, bounds)).toBe(true);
    expect(room.max[0]).toBeLessThan(ARENA.bounds.min[0]);
    expect(contains(arena, ARENA.bounds)).toBe(true);
    expect(arena.min[0]).toBe(ARENA.bounds.min[0] - SHADOW.margin);
    expect(arena.min[1]).toBe(ARENA.origin[1]);
  });
});

// R4: in the arena the room is not drawn; in the room the arena is drawn only while a match runs (004 FR-026: the knocked-out watch from the room).
describe('drawn', () => {
  it.each([
    [true, false, { room: false, arena: true }],
    [true, true, { room: false, arena: true }],
    [false, false, { room: true, arena: false }],
    [false, true, { room: true, arena: true }],
  ])('in the arena %s, match running %s', (inArena, match, expected) => expect(drawn(inArena, match)).toEqual(expected));
});
