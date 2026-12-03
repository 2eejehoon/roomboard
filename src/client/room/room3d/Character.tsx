// 005 FR-001·010·024, research R3: every avatar is the self-made character file. The body and the look's hair merge into one
// skinned mesh under one material, so a character is one draw; the look's colours are a uniform array the shader picks from by
// the slot number in the vertex colour's red channel (G: baked occlusion, B: blush or hair sheen).
import { useAnimations, useGLTF } from '@react-three/drei';
import { Component, useEffect, useMemo, type ReactNode } from 'react';
import { Color, LinearSRGBColorSpace, MeshStandardMaterial, SkinnedMesh, type BufferGeometry, type Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import style from '../../../../scripts/characters/style.json';
import { colorsOf, type Look } from '../../../core/look.ts';
import type { Pose } from '../../../core/room-session.ts';
import { shadowed } from './RemoteAvatar.tsx';

export const CHARACTER_URL = '/assets/characters/characters.glb';
// shortcut: crouch (006 move.a) stands idle and the arena has no stance yet; US2 (tasks T013) plays every clip from pose.ts.
const CLIPS: Record<Pose['a'], string> = { idle: 'Idle', walk: 'Walk', run: 'Run', jump: 'Jump', crouch: 'Idle' };
const SCALE = 0.5; // the generator exports at 2 units a metre (UNITS), so the character is 1.55 m

// The generator wrote the guide's hex values into the baked colours as linear numbers (v2, approved); keep them as they are.
const raw = (hex: string) => new Color().setRGB(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]), LinearSRGBColorSpace);

function material(look: Look): MeshStandardMaterial {
  const colors = colorsOf(look);
  const palette = style.slots.map((s) => raw(colors[s]));
  const m = new MeshStandardMaterial({ roughness: style.material.roughness, metalness: style.material.metalness });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPalette = { value: palette };
    shader.uniforms.uBlush = { value: raw(style.palette.fixed.blush) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 color;\nvarying vec3 vSlot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlot = color.rgb;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 uPalette[${palette.length}];\nuniform vec3 uBlush;\nvarying vec3 vSlot;`).replace(
      '#include <color_fragment>',
      `int slot = int(floor(vSlot.r * 255.0 / ${style.slotStep}.0 + 0.5));
      vec3 base = mix(uPalette[slot], slot == 0 ? uBlush : vec3(1.0), vSlot.b);
      float k = 0.5 + 0.5 * pow(vSlot.g, 0.8); // warm occlusion: green and blue fall off faster (style guide)
      diffuseColor.rgb = base * vec3(k, pow(k, 1.2), pow(k, 1.3));`,
    );
  };
  return m;
}

// One merged geometry per hair style, shared by every instance.
const geometries = new Map<string, BufferGeometry>();

function Body({ look, a }: { look: Look; a: Pose['a'] }) {
  const gltf = useGLTF(CHARACTER_URL);
  const hair = `hair-${look[1]}`;
  // Skinned meshes need their own skeleton per instance.
  const scene = useMemo(() => {
    const model = clone(gltf.scene);
    const parts: Record<string, SkinnedMesh> = {};
    model.traverse((o: Object3D) => {
      if (o instanceof SkinnedMesh) parts[o.name] = o;
    });
    const body = parts.body;
    const geometry = geometries.get(hair) ?? mergeGeometries([body.geometry, parts[hair].geometry]);
    geometries.set(hair, geometry);
    const mesh = new SkinnedMesh(geometry, material(look));
    model.userData.material = mesh.material;
    mesh.bind(body.skeleton, body.bindMatrix);
    body.parent!.add(mesh);
    for (const p of Object.values(parts)) p.removeFromParent();
    return shadowed(model);
  }, [gltf.scene, hair, look]);
  useEffect(() => () => (scene.userData.material as MeshStandardMaterial).dispose(), [scene]); // one per person; the geometry is shared
  const { actions } = useAnimations(gltf.animations, scene);
  useEffect(() => {
    const action = actions[CLIPS[a]];
    action?.reset().fadeIn(0.2).play();
    return () => void action?.fadeOut(0.2);
  }, [actions, a]);
  return <primitive object={scene} scale={SCALE} />;
}

// spec Edge Case: without the character file the room stays 3D and the name tags still show (the scene's boundary would drop to 2D).
class NoBody extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? null : this.props.children);
}

export const Character = (props: { look: Look; a: Pose['a'] }) => (
  <NoBody>
    <Body {...props} />
  </NoBody>
);
useGLTF.preload(CHARACTER_URL); // FR-025: with the room's first models, before anyone else's look is known
