import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEMES, THEME_IDS, zoneAt, type Look, type Vec3 } from '../../src/core/themes.ts';
import style from '../../scripts/characters/style.json' with { type: 'json' };
import { aces, ciede2000, hexRGB, lab, luminance, toLinear, toSRGB, type RGB } from './colour.ts';

const inside = (p: Vec3, { min, max }: { min: Vec3; max: Vec3 }) => p.every((v, i) => v >= min[i] && v <= max[i]);

describe('themes', () => {
  it('has three themes with unique ids', () => {
    expect(THEME_IDS).toHaveLength(3);
    expect(new Set(THEME_IDS).size).toBe(3);
    expect(THEME_IDS).toContain('cafe');
    expect(Object.keys(THEMES).sort()).toEqual([...THEME_IDS].sort());
  });

  it.each(THEME_IDS)('%s: spawn and default objects are inside the bounds, object ids unique', (id) => {
    const theme = THEMES[id];
    expect(theme.id).toBe(id);
    expect(theme.nameKey).toBe(`theme.${id}`);
    expect(inside(theme.spawn, theme.bounds)).toBe(true);
    expect(theme.defaultObjects.length).toBeGreaterThan(0);
    for (const o of theme.defaultObjects) expect(inside(o.position, theme.bounds), o.id).toBe(true);
    expect(new Set(theme.defaultObjects.map((o) => o.id)).size).toBe(theme.defaultObjects.length);
  });
});

// T055: rough position for the 2D list (data-model.md Zone, screens.md S3 2D).
describe('zoneAt', () => {
  it.each(THEME_IDS)('%s: the spawn is near the entrance, and only the last zone covers the rest', (id) => {
    expect(zoneAt(id, THEMES[id].spawn)).toBe('zone.entrance');
    const zones = THEMES[id].zones;
    expect(zones.at(-1)!.area).toBeUndefined();
    expect(zones.slice(0, -1).every((z) => z.area)).toBe(true);
  });

  it.each(THEME_IDS)('%s: every zone holds some point of the floor', (id) => {
    const { min, max } = THEMES[id].bounds;
    const seen = new Set<string>();
    for (let x = min[0]; x <= max[0]; x++) for (let z = min[2]; z <= max[2]; z++) seen.add(zoneAt(id, [x, 0, z]));
    expect([...seen].sort()).toEqual([...new Set(THEMES[id].zones.map((z) => z.nameKey))].sort());
  });

  it('the first zone that holds the point wins; height does not matter', () => {
    expect(zoneAt('cafe', [0, 0, -5])).toBe('zone.counter');
    expect(zoneAt('cafe', [-3, 0, -1])).toBe('zone.tables');
    expect(zoneAt('cafe', [0, 3, 4])).toBe('zone.entrance');
    expect(zoneAt('library', [-7, 0, -2])).toBe('zone.shelves');
    expect(zoneAt('library', [0, 0, -3])).toBe('zone.desk');
    expect(zoneAt('garden', [0, 0, 0])).toBe('zone.well');
    expect(zoneAt('garden', [-6, 0, -6])).toBe('zone.trees');
  });
});

// T067: the 3D room loads every object's GLB from public/assets; a missing file fails the whole scene. (No HDRI since 003 research R1.)
describe('theme assets', () => {
  it.each(THEME_IDS)('%s has a GLB for every object', (id) => {
    const assets = new URL('../../public/assets/', import.meta.url);
    const files = [...THEMES[id].defaultObjects.map((o) => `models/${o.assetId}.glb`)];
    expect(files.filter((f) => !existsSync(new URL(f, assets)))).toEqual([]);
  });
});

// 003/007 data-model "look": what a theme looks like in 3D (walls or sky, key, fill and rim light, fog).
describe('look', () => {
  const hex = /^#[0-9a-f]{6}$/;
  it.each(THEME_IDS)('%s: follows the data-model rules', (id) => {
    const { look, bounds } = THEMES[id];
    for (const c of [look.floor, look.sky, look.key.color, look.fill.sky, look.fill.ground, look.rim.color, look.arena.sky, look.arena.horizon]) expect(c).toMatch(hex);
    for (const i of [look.key.intensity, look.fill.intensity, look.rim.intensity]) expect(i).toBeGreaterThan(0);
    expect(look.key.direction[1]).toBeLessThan(0);
    if (look.kind === 'indoor') expect(look.wall).toMatch(hex);
    else {
      const diagonal = Math.hypot(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]);
      expect(look.fog.near).toBeLessThan(look.fog.far);
      expect(look.fog.far).toBeGreaterThanOrEqual(diagonal);
    }
  });

});

// 007 SC-006, FR-012a, research R6 (precedent 2026-11-27-map-lighting-for-characters): the theme's mood comes from floor, walls
// and sky; the real-time light on a character stays near white. Computed as three.js shows it: Lambert (albedo / π × light)
// under every real-time light, then ACES filmic and sRGB, on 005's palette (skin, tops, hair) facing up and facing the camera.
// The render check with the same rules on the real scene is visual.spec (tasks T033).
type Lit = { dirs: { color: string; intensity: number; toward: Vec3 }[]; hemi: { sky: string; ground: string; intensity: number } };
const norm = (v: number[]) => v.map((x) => x / Math.hypot(...v)) as Vec3;
// The rim comes from behind the character, opposite the default camera (which looks toward -z), and above.
const lightsOf = ({ key, fill, rim }: Look): Lit => ({
  dirs: [
    { ...key, toward: norm(key.direction.map((x) => -x)) },
    { ...rim, toward: norm([0, 1, -1]) },
  ],
  hemi: fill,
});
const white = ({ dirs, hemi }: Lit): Lit => ({ dirs: dirs.map((d) => ({ ...d, color: '#ffffff' })), hemi: { ...hemi, sky: '#ffffff', ground: '#ffffff' } });
// Linear on-screen colour of a surface: the tone-mapped light it sends back.
function shade(albedo: string, n: Vec3, { dirs, hemi }: Lit): RGB {
  const a = hexRGB(albedo).map(toLinear);
  const up = 0.5 * n[1] + 0.5;
  const light = [0, 1, 2].map((i) => {
    const sky = toLinear(hexRGB(hemi.sky)[i]!);
    const ground = toLinear(hexRGB(hemi.ground)[i]!);
    let e = (ground + (sky - ground) * up) * hemi.intensity;
    for (const d of dirs) e += toLinear(hexRGB(d.color)[i]!) * d.intensity * Math.max(0, n[0] * d.toward[0] + n[1] * d.toward[1] + n[2] * d.toward[2]);
    return e;
  });
  return aces(a.map((v, i) => (v / Math.PI) * light[i]!) as RGB);
}
const { palette } = style as { palette: { skin: string[]; top: string[]; hair: string[] } };
const BODY = [palette.skin[0]!, palette.skin[2]!, ...palette.top, palette.hair[0]!, palette.hair[2]!];
const NORMALS: Vec3[] = [[0, 1, 0], [0, 0, 1]]; // facing up, facing the camera (the camera looks toward -z)
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe.each(THEME_IDS)('%s SC-006: real-time light keeps a character its own colours', (id) => {
  const { look } = THEMES[id];
  const lit = lightsOf(look);
  const samples = BODY.flatMap((c) => NORMALS.map((n) => [c, n] as const));

  it.each(samples)('%s facing %j: within CIEDE2000 10 of the same scene in white light', (c, n) => {
    expect(ciede2000(lab(shade(c, n, lit)), lab(shade(c, n, white(lit))))).toBeLessThanOrEqual(10);
  });

  it('no colour blows out (a channel ≥ 250) in the theme light that does not in white light', () => {
    const blown = (rgb: RGB) => rgb.some((v) => toSRGB(v) * 255 >= 250);
    expect(samples.filter(([c, n]) => blown(shade(c, n, lit)) && !blown(shade(c, n, white(lit)))).map(([c, n]) => `${c} ${n}`)).toEqual([]);
  });

  it('the character stands out from the floor: brightness contrast ≥ 1.5', () => {
    const body = samples.reduce((s, [c, n]) => s + luminance(shade(c, n, lit)), 0) / samples.length;
    expect(contrast(body, luminance(shade(look.floor, [0, 1, 0], lit)))).toBeGreaterThanOrEqual(1.5);
  });
});
