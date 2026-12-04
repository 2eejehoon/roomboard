import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { inspect } from '../../scripts/characters/check.mjs';
import { CLIPS } from '../../src/core/brawl/pose.ts';

// 005 T011: the clips in the character file are exactly the ones pose.ts picks from (no missing clip, no test pose shipped).
it('characters.glb holds exactly the CLIPS of pose.ts', () => {
  const { clips } = inspect(readFileSync(new URL('../../public/assets/characters/characters.glb', import.meta.url)));
  expect([...clips].sort()).toEqual([...CLIPS].sort());
});

// A bone without a channel in a clip keeps whatever the last clip left it at in three (a crouch showed straight legs, T011).
it('every clip turns every bone (no channel dropped as constant)', () => {
  const buf = readFileSync(new URL('../../public/assets/characters/characters.glb', import.meta.url));
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const joints = gltf.skins[0].joints.length;
  const missing = gltf.animations
    .map((a: { name: string; channels: { target: { path: string } }[] }) => [a.name, a.channels.filter((c) => c.target.path === 'rotation').length])
    .filter(([, n]: [string, number]) => n < joints);
  expect(missing).toEqual([]);
});
