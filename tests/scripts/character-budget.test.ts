import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
const part = ({ tris = 1000, materials = 1, joints = 21, attrs = ATTRS }: { tris?: number; materials?: number; joints?: number; attrs?: object } = {}) =>
  glb({
    asset: { version: '2.0' },
    accessors: [{ count: tris * 3 }, { count: 10 }],
    meshes: [{ primitives: [{ indices: 0, attributes: attrs, material: 0, targets: [{ POSITION: 1 }] }] }],
    materials: Array.from({ length: materials }, () => ({})),
    nodes: Array.from({ length: joints }, (_, i) => ({ name: `b${i}` })),
    skins: [{ joints: Array.from({ length: joints }, (_, i) => i) }],
  });

function dir(files: Record<string, Buffer>) {
  const d = mkdtempSync(join(tmpdir(), 'chars-'));
  for (const [name, buf] of Object.entries(files)) writeFileSync(join(d, name), buf);
  return d;
}

describe('check.mjs', () => {
  it('reads triangles, materials and joints', () => {
    expect(inspect(part({ tris: 1234, materials: 2, joints: 5 }))).toMatchObject({ tris: 1234, materials: 2, joints: ['b0', 'b1', 'b2', 'b3', 'b4'], morphs: 1 });
  });
  it('passes parts within the budget', () => {
    expect(check(dir({ 'body.glb': part({ tris: 6000 }), 'hair-0.glb': part({ tris: 1500 }), 'hair-1.glb': part({ tris: 1200 }) }), budget)).toEqual([]);
  });
  it('fails only the items over', () => {
    const over = check(dir({ 'body.glb': part({ tris: 9000, materials: 2 }), 'hair-0.glb': part({ tris: 1500, joints: 25 }) }), budget);
    expect(over).toEqual(['body.glb materials 2 > 1', 'hair-0.glb joints 25 > 24', 'hair-0.glb joint names differ from body.glb', 'body+hair LOD0 triangles 10500 > 10000']);
  });
  it('fails a part that cannot merge with the body (attributes or morph targets differ)', () => {
    const over = check(dir({ 'body.glb': part(), 'hair-0.glb': part({ attrs: { POSITION: 1, NORMAL: 1 } }) }), budget);
    expect(over).toEqual(['hair-0.glb attributes differ from body.glb']);
  });
});
