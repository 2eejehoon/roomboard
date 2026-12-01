import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 005 style-guide.md is the source; scripts/characters/style.json carries its values for the generator and the client.
const guide = readFileSync(new URL('../../specs/005-own-characters/style-guide.md', import.meta.url), 'utf8');
const style = JSON.parse(readFileSync(new URL('../../scripts/characters/style.json', import.meta.url), 'utf8'));
const row = (name: string) => guide.split('\n').find((l) => l.startsWith(`| ${name} |`) || l.startsWith(`| ${name} (`) || l.startsWith(`| ${name} /`)) ?? '';
const colors = (line: string) => line.match(/#[0-9a-f]{6}/g) ?? [];

describe('style.json follows the style guide', () => {
  it('slot counts are the FR-010 starting counts', () => {
    const p = style.palette;
    expect([p.skin, p.hair, p.top, p.bottom, p.trim, p.eye].map((l: unknown[]) => l.length)).toEqual([6, 7, 8, 5, 4, 4]);
  });
  it.each([['skin', '피부'], ['hair', '머리'], ['top', '윗옷'], ['bottom', '아래옷'], ['eye', '눈']])('%s is the guide row, in order', (slot, name) => {
    expect(style.palette[slot]).toEqual(colors(row(name)));
  });
  it('trim sets are the guide row (shoe / sole / glove / top2), in order', () => {
    const sets = style.palette.trim.map((t: Record<string, string>) => [t.shoe, t.sole, t.glove, t.top2]).flat();
    expect(sets).toEqual(colors(row('장식 세트')));
  });
  it('fixed colours are the guide row', () => {
    const f = style.palette.fixed;
    expect([f.white, f.ink, f.lash, f.mouth, f.blush]).toEqual(colors(row('고정')));
  });
  it('proportions are the guide table', () => {
    const { z, height, shoulderWidth, arm } = style.proportions;
    expect(row('키')).toContain(String(height));
    expect(row('어깨 높이')).toContain(`${z.shoulder} / ${shoulderWidth}`);
    expect(row('허리')).toContain(`${z.waist} / ${z.hip} / ${z.knee} / ${z.ankle}`);
    expect(row('팔')).toContain(`${arm.upper} · ${arm.fore} · ${arm.hand}`);
    expect(row('팔')).toContain(`${arm.downDeg}°`);
  });
  it('slots fit the vertex colour, and every top shape maps each zone to a colour slot', () => {
    expect(new Set(style.slots).size).toBe(style.slots.length);
    expect((style.slots.length - 1) * style.slotStep).toBeLessThanOrEqual(255);
    const zones = ['sleeveHi', 'sleeveLo', 'forearm', 'zip'];
    expect(style.slots.slice(-zones.length)).toEqual(zones);
    for (const shape of style.topShapes) for (const z of zones) expect(style.slots.slice(0, -zones.length), `${shape.name} ${z}`).toContain(shape[z]);
  });
  it('shape counts are the FR-010 starting counts (hair 5, top 3)', () => {
    expect([style.hairStyles.length, style.topShapes.length]).toEqual([5, 3]);
  });
});
