import { describe, expect, it } from 'vitest';
import style from '../../scripts/characters/style.json' with { type: 'json' };
import { colorsOf, LOOK_SLOTS, lookFor, type Look } from '../../src/core/look.ts';

// Fixed v4-shaped keys, so the distribution check gives the same answer every run.
const keys = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);

describe('lookFor (005 FR-010·011, research R4)', () => {
  it('is the same for the same device key and inside every slot', () => {
    for (const k of keys(200)) {
      const look = lookFor(k);
      expect(lookFor(k)).toEqual(look);
      expect(look).toHaveLength(LOOK_SLOTS.length);
      look.forEach((v, i) => expect(v).toBeLessThan(LOOK_SLOTS[i].count));
    }
  });

  it('spreads every slot evenly (chi-square, 100k keys)', () => {
    const looks = keys(100_000).map(lookFor);
    LOOK_SLOTS.forEach(({ name, count }, i) => {
      const seen = new Array(count).fill(0);
      for (const l of looks) seen[l[i]]++;
      const e = looks.length / count;
      const chi = seen.reduce((s, o) => s + (o - e) ** 2 / e, 0);
      expect(chi, name).toBeLessThan(30); // df ≤ 7: p ≈ 1e-4
    });
  });

  it('keeps look collisions within FR-011 at the starting counts', () => {
    const n = (name: string) => LOOK_SLOTS.find((s) => s.name === name)!.count;
    const all = LOOK_SLOTS.reduce((p, s) => p * s.count, 1);
    const pair = (people: number, kinds: number) => 1 - Math.exp(-(people * (people - 1)) / 2 / kinds);
    expect(all).toBe(403_200);
    expect(pair(20, all)).toBeLessThanOrEqual(0.01);
    expect(pair(5, n('hairStyle') * n('hairColor') * n('topColor'))).toBeLessThanOrEqual(0.05);
  });

  it('counts come from style.json, the generator’s source', () => {
    const p = style.palette;
    expect(LOOK_SLOTS.map((s) => s.count)).toEqual([p.skin.length, style.hairStyles.length, p.hair.length, style.topShapes.length, p.top.length, p.bottom.length, p.trim.length, p.eye.length]);
  });
});

describe('colorsOf', () => {
  const look: Look = [1, 0, 0, 2, 3, 4, 1, 0];
  const c = colorsOf(look);
  it('gives every vertex-colour slot a colour', () => {
    for (const s of style.slots) expect(c[s as keyof typeof c], s).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('picks the look’s colours, the trim set and the top shape’s zones', () => {
    expect([c.skin, c.hair, c.top, c.bottom, c.eye]).toEqual([style.palette.skin[1], style.palette.hair[0], style.palette.top[3], style.palette.bottom[4], style.palette.eye[0]]);
    expect([c.shoe, c.sole, c.glove, c.top2]).toEqual(Object.values(style.palette.trim[1]));
    expect([c.sleeveHi, c.sleeveLo, c.forearm, c.zip]).toEqual([c.skin, c.skin, c.skin, c.top]); // sleeveless
    expect(c.irisdark).toBe('#1c4060'); // eye × 0.45
  });
});
