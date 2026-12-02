#!/usr/bin/env node
// 005 FR-020~024 (plan "성능 측정"): the character files' budget, read from budget.json. Fails with `<file> <item> <value> > <limit>`.
// Parts (body.glb, hair-N.glb, …-lod1.glb) are merged into one mesh at runtime, so each must carry the body's attributes, morph
// targets and joints. Reads the GLB JSON chunk only: counts live in the accessors, compressed or not.
// Usage: node scripts/characters/check.mjs [dir]   (default public/assets/characters)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @param {Buffer} buf */
export function inspect(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const binStart = 20 + jsonLen + 8;
  const acc = gltf.accessors ?? [];
  const prims = (gltf.meshes ?? []).flatMap((/** @type {any} */ m) => m.primitives);
  const tris = prims.reduce((/** @type {number} */ n, /** @type {any} */ p) => n + Math.floor(acc[p.indices ?? p.attributes.POSITION].count / 3), 0);
  const images = (gltf.images ?? []).map((/** @type {any} */ img) => {
    const view = gltf.bufferViews[img.bufferView];
    const at = binStart + (view.byteOffset ?? 0);
    return { bytes: view.byteLength, w: buf.readUInt32BE(at + 16), h: buf.readUInt32BE(at + 20) }; // PNG IHDR
  });
  return {
    bytes: buf.length,
    tris,
    materials: (gltf.materials ?? []).length,
    joints: (gltf.skins?.[0]?.joints ?? []).map((/** @type {number} */ i) => gltf.nodes[i].name),
    attrs: prims.map((/** @type {any} */ p) => Object.keys(p.attributes).sort().join(',')).join('|'),
    morphs: prims[0]?.targets?.length ?? 0,
    images,
    clips: (gltf.animations ?? []).map((/** @type {any} */ a) => a.name),
  };
}

/** @param {string} dir @param {any} budget @returns {string[]} */
export function check(dir, budget) {
  const over = /** @type {string[]} */ ([]);
  /** @param {string} what @param {string} item @param {number} value @param {number} limit */
  const cap = (what, item, value, limit) => value > limit && over.push(`${what} ${item} ${value} > ${limit}`);
  const names = readdirSync(dir).filter((f) => f.endsWith('.glb')).sort();
  const info = Object.fromEntries(names.map((f) => [f, inspect(readFileSync(join(dir, f)))]));
  const body = info['body.glb'];
  if (!body) return [`${dir} has no body.glb`];
  const meshes = names.filter((f) => info[f].tris > 0);
  for (const f of meshes) {
    cap(f, 'materials', info[f].materials, budget.draws.perCharacter);
    cap(f, 'joints', info[f].joints.length, budget.bones.joints);
    if (f === 'body.glb') continue;
    if (info[f].joints.join() !== body.joints.join()) over.push(`${f} joint names differ from body.glb`);
    if (info[f].attrs !== body.attrs || info[f].morphs !== body.morphs) over.push(`${f} attributes differ from body.glb`);
  }
  const images = names.flatMap((f) => info[f].images);
  cap('all files', 'images', images.length, budget.texture.images);
  for (const img of images) {
    cap('image', 'width', img.w, budget.texture.size);
    cap('image', 'height', img.h, budget.texture.size);
    cap('image', 'KB', Math.ceil(img.bytes / 1024), budget.texture.KB);
  }
  // One person: the body and the largest part of each kind (hair-N, top-N), per LOD.
  for (const [lod, limit] of /** @type {const} */ ([['', budget.triangles.lod0], ['-lod1', budget.triangles.lod1]])) {
    const own = (/** @type {string} */ f) => (lod ? f.endsWith('-lod1.glb') : !f.includes('-lod1'));
    const kinds = [...new Set(meshes.filter(own).map((f) => f.split(/[-.]/)[0]))];
    if (!kinds.includes('body')) continue;
    const biggest = (/** @type {string} */ k) => Math.max(...meshes.filter((f) => own(f) && f.split(/[-.]/)[0] === k).map((f) => info[f].tris));
    cap(kinds.join('+'), `LOD${lod ? 1 : 0} triangles`, kinds.reduce((n, k) => n + biggest(k), 0), limit);
  }
  const MB = (/** @type {number} */ b) => Math.round((b / 1e6) * 1000) / 1000;
  const size = (/** @type {string} */ f) => statSync(join(dir, f)).size;
  cap('all files', 'MB', MB(names.reduce((n, f) => n + size(f), 0)), budget.files.totalMB);
  const lod0 = names.filter((f) => !f.includes('-lod1'));
  const kinds = [...new Set(lod0.map((f) => f.split(/[-.]/)[0]))];
  cap('one person', 'MB', MB(kinds.reduce((n, k) => n + Math.max(...lod0.filter((f) => f.split(/[-.]/)[0] === k).map(size)), 0)), budget.files.personMB);
  return over;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? 'public/assets/characters';
  const budget = JSON.parse(readFileSync(new URL('./budget.json', import.meta.url), 'utf8'));
  const over = check(dir, budget);
  for (const line of over) console.log(`check-characters: ${line}`);
  if (over.length) process.exit(1);
  console.log(`check-characters: ok (${dir})`);
}
