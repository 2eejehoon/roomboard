#!/usr/bin/env node
// 005 FR-020~024 (plan "성능 측정"): the character file's budget, read from budget.json. Fails with `<what> <item> <value> > <limit>`.
// characters.glb holds every part (body, hair-N, …-lod1) on one skin and is merged into one mesh at runtime, so each part must carry
// the body's attributes and morph targets. Reads the GLB JSON chunk only: counts live in the accessors, compressed or not.
// Usage: node scripts/characters/check.mjs [file]   (default public/assets/characters/characters.glb)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @param {Buffer} buf */
export function inspect(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const binStart = 20 + jsonLen + 8;
  const acc = gltf.accessors ?? [];
  /** @type {{ name: string, skin: number, tris: number, attrs: string, morphs: number, prims: number }[]} */
  const meshes = (gltf.nodes ?? [])
    .filter((/** @type {any} */ n) => n.mesh !== undefined)
    .map((/** @type {any} */ n) => {
      const prims = gltf.meshes[n.mesh].primitives;
      return {
        name: n.name,
        skin: n.skin,
        tris: prims.reduce((/** @type {number} */ t, /** @type {any} */ p) => t + Math.floor(acc[p.indices ?? p.attributes.POSITION].count / 3), 0),
        attrs: prims.map((/** @type {any} */ p) => Object.keys(p.attributes).sort().join(',')).join('|'),
        morphs: prims[0]?.targets?.length ?? 0,
        prims: prims.length,
      };
    });
  const images = (gltf.images ?? []).map((/** @type {any} */ img) => {
    if (img.bufferView === undefined || img.mimeType !== 'image/png') return null; // reported by check()
    const view = gltf.bufferViews[img.bufferView];
    const at = binStart + (view.byteOffset ?? 0);
    return { bytes: view.byteLength, w: buf.readUInt32BE(at + 16), h: buf.readUInt32BE(at + 20) }; // PNG IHDR
  });
  return {
    bytes: buf.length,
    meshes,
    materials: (gltf.materials ?? []).length,
    skins: (gltf.skins ?? []).map((/** @type {any} */ s) => s.joints.length),
    images,
    clips: (gltf.animations ?? []).map((/** @type {any} */ a) => a.name),
  };
}

/** @param {Buffer} buf @param {any} budget @returns {string[]} */
export function check(buf, budget) {
  const over = /** @type {string[]} */ ([]);
  /** @param {string} what @param {string} item @param {number} value @param {number} limit */
  const cap = (what, item, value, limit) => value > limit && over.push(`${what} ${item} ${value} > ${limit}`);
  const info = inspect(buf);
  const body = info.meshes.find((m) => m.name === 'body');
  if (!body) return ['no body mesh'];
  cap('file', 'materials', info.materials, budget.draws.perCharacter);
  if (info.skins.length !== 1 || body.skin === undefined) over.push(`file skins ${info.skins.length}, body on ${body.skin ?? 'none'}: want one skin under every mesh`);
  cap('skin', 'joints', Math.max(...info.skins), budget.bones.joints);
  for (const m of info.meshes) {
    // three draws one call per primitive; body and hair merge into one, so each part must be one primitive
    cap(m.name, 'primitives', m.prims, budget.draws.perCharacter);
    if (m.skin !== body.skin) over.push(`${m.name} is not on the body's skin`);
    if (m.attrs !== body.attrs || m.morphs !== body.morphs) over.push(`${m.name} attributes differ from body`);
  }
  cap('file', 'images', info.images.length, budget.texture.images);
  for (const img of info.images) {
    if (!img) {
      over.push('image is not an embedded PNG');
      continue;
    }
    cap('image', 'width', img.w, budget.texture.size);
    cap('image', 'height', img.h, budget.texture.size);
    cap('image', 'KB', Math.ceil(img.bytes / 1024), budget.texture.KB);
  }
  // One person: the body and the largest part of each kind (hair-N), per LOD.
  for (const [lod, limit] of /** @type {const} */ ([['', budget.triangles.lod0], ['-lod1', budget.triangles.lod1]])) {
    const own = info.meshes.filter((m) => (lod ? m.name.endsWith(lod) : !m.name.includes('-lod')));
    const kinds = [...new Set(own.map((m) => m.name.split('-')[0]))];
    if (!own.length) continue;
    if (!kinds.includes('body')) {
      over.push(`LOD${lod ? 1 : 0} parts without a body${lod}`);
      continue;
    }
    const sum = kinds.reduce((n, k) => n + Math.max(...own.filter((m) => m.name.split('-')[0] === k).map((m) => m.tris)), 0);
    cap(kinds.join('+'), `LOD${lod ? 1 : 0} triangles`, sum, limit);
  }
  // Everyone downloads the one file, so it is both the total and one person's share.
  const MB = Math.round((info.bytes / 1e6) * 1000) / 1000;
  cap('file', 'MB', MB, Math.min(budget.files.totalMB, budget.files.personMB));
  return over;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? 'public/assets/characters/characters.glb';
  const budget = JSON.parse(readFileSync(new URL('./budget.json', import.meta.url), 'utf8'));
  const over = check(readFileSync(file), budget);
  for (const line of over) console.log(`check-characters: ${line}`);
  if (over.length) process.exit(1);
  console.log(`check-characters: ok (${file})`);
}
