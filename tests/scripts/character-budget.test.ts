import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check, inspect } from '../../scripts/characters/check.mjs';

const budget = JSON.parse(readFileSync(new URL('../../scripts/characters/budget.json', import.meta.url), 'utf8')) as Record<string, Record<string, string | number>>;
const spec = readFileSync(new URL('../../specs/005-own-characters/spec.md', import.meta.url), 'utf8');

// 005 plan "성능 측정": every number in budget.json is written in its FR's bullet (with its continuation lines).
describe('character budget matches the spec', () => {
  it.each(Object.entries(budget))('%s', (_, { row, ...numbers }) => {
    const start = spec.indexOf(`- **${row}**`);
    expect(start, `spec has no ${row}`).toBeGreaterThan(-1);
    const bullet = spec.slice(start, spec.indexOf('\n- **', start + 1));
    for (const [key, n] of Object.entries(numbers)) {
      const written = [String(n), Number(n).toLocaleString('en'), `${n}.0`].map((w) => w.replace('.', '\\.'));
      expect(bullet, `${row} ${key}`).toMatch(new RegExp(`(^|[^\\d,.])(${written.join('|')})(?!\\d|[,.]\\d)`));
    }
  });
});

// A GLB with only a JSON chunk (counts live in accessors, so no binary data is needed for the check).
function glb(json: object): Buffer {
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, Buffer.from(text)]);
}
const ATTRS = { POSITION: 1, NORMAL: 1, COLOR_0: 1, JOINTS_0: 1, WEIGHTS_0: 1 };
type Part = { name: string; tris: number; attrs?: object; skin?: number; prims?: number };
const file = (parts: Part[], { materials = 1, joints = [21] }: { materials?: number; joints?: number[] } = {}) =>
  glb({
    asset: { version: '2.0' },
    accessors: [...parts.map((p) => ({ count: p.tris * 3 })), { count: 10 }],
    meshes: parts.map((p, i) => ({ primitives: Array.from({ length: p.prims ?? 1 }, () => ({ indices: i, attributes: p.attrs ?? ATTRS, targets: [{ POSITION: parts.length }] })) })),
    nodes: parts.map((p, i) => ({ name: p.name, mesh: i, skin: 'skin' in p ? p.skin : 0 })),
    materials: Array.from({ length: materials }, () => ({})),
    skins: joints.map((n) => ({ joints: Array.from({ length: n }, (_, i) => i) })),
  });

describe('check.mjs', () => {
  it('reads each mesh, the skins and materials', () => {
    expect(inspect(file([{ name: 'body', tris: 1234 }], { materials: 2, joints: [5] }))).toMatchObject({
      meshes: [{ name: 'body', tris: 1234, morphs: 1, skin: 0 }],
      materials: 2,
      skins: [5],
    });
  });
  it('passes parts within the budget', () => {
    expect(check(file([{ name: 'body', tris: 7800 }, { name: 'hair-0', tris: 1400 }, { name: 'hair-1', tris: 2100 }, { name: 'body-lod1', tris: 1900 }, { name: 'hair-0-lod1', tris: 500 }]), budget)).toEqual([]);
  });
  it('fails only the items over', () => {
    const over = check(file([{ name: 'body', tris: 9000 }, { name: 'hair-0', tris: 1500 }, { name: 'body-lod1', tris: 2600 }], { materials: 2, joints: [25] }), budget);
    expect(over).toEqual(['file materials 2 > 1', 'skin joints 25 > 24', 'body+hair LOD0 triangles 10500 > 10000', 'body LOD1 triangles 2600 > 2500']);
  });
  it('fails LOD1 parts without a body-lod1, and a part with two primitives', () => {
    expect(check(file([{ name: 'body', tris: 100 }, { name: 'hair-0-lod1', tris: 3000 }]), budget)).toEqual(['LOD1 parts without a body-lod1']);
    expect(check(file([{ name: 'body', tris: 100, prims: 2 }]), budget)).toEqual(['body primitives 2 > 1']);
  });
  it('fails a part that cannot merge with the body (attributes, morph targets or skin differ)', () => {
    const over = check(file([{ name: 'body', tris: 100 }, { name: 'hair-0', tris: 100, attrs: { POSITION: 1, NORMAL: 1 } }, { name: 'hair-1', tris: 100, skin: 1 }], { joints: [21, 21] }), budget);
    expect(over).toEqual(['file skins 2, body on 0: want one skin under every mesh', 'hair-0 attributes differ from body', 'hair-1 is not on the body\'s skin']);
  });
  it('fails a file without a skin (no animation would bind)', () => {
    expect(check(file([{ name: 'body', tris: 100, skin: undefined }], { joints: [] }), budget)).toContain('file skins 0, body on none: want one skin under every mesh');
  });
});
