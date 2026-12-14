// 005 FR-001·010·024, research R3: every avatar is the self-made character file. The body and the look's hair merge into one
// skinned mesh under one material, so a character is one draw; the look's colours are a uniform array the shader picks from by
// the slot number in the vertex colour's red channel (G: baked occlusion, B: blush or hair sheen).
import { Billboard, Html, useAnimations, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Component, useEffect, useMemo, useRef, type ReactNode, type Ref, type RefObject } from 'react';
import {
  AdditiveBlending,
  Color,
  LinearSRGBColorSpace,
  LoopRepeat,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SkinnedMesh,
  type AnimationAction,
  type BufferGeometry,
  type Group,
  type Mesh,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import style from '../../../../scripts/characters/style.json';
import { colorsOf, type Look } from '../../../core/look.ts';
import { playable, poseOf } from '../../../core/brawl/pose.ts';
import { TUNING } from '../../../core/brawl/tuning.ts';
import type { Pose } from '../../../core/room-session.ts';
import { impactOf, poseInput, type Impact } from '../../brawl/body.ts';
import { LOOKS } from '../../brawl/looks.ts';
import type { FighterView } from '../../brawl/store.ts';
import { shadowed } from './RemoteAvatar.tsx';

export const CHARACTER_URL = '/assets/characters/characters.glb';
const SCALE = 0.5; // the generator exports at 2 units a metre (UNITS), so the character is 1.55 m
const MID = 0.7; // metres: the tumble turns the body about this height, and the spark shows there
// What a body reads every frame (005 T013): the fighter's events, the server clock now, and whether it stands in the arena.
export type BodySource = () => { f: FighterView | undefined; now: number; arena: boolean };
const outside: BodySource = () => ({ f: undefined, now: 0, arena: false });

// The generator wrote the guide's hex values into the baked colours as linear numbers (v2, approved); keep them as they are.
const raw = (hex: string) => new Color().setRGB(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]), LinearSRGBColorSpace);

function material(look: Look): MeshStandardMaterial {
  const colors = colorsOf(look);
  const palette = style.slots.map((s) => raw(colors[s]));
  // emissive: the hit flash (body.ts), white at emissiveIntensity 0..1
  const m = new MeshStandardMaterial({ roughness: style.material.roughness, metalness: style.material.metalness, emissive: 0xffffff, emissiveIntensity: 0 });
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

function Body({ look, a, body }: { look: Look; a: Pose['a']; body: BodySource }) {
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
  const playing = useRef<AnimationAction | null>(null);
  const move = useRef<Moved>({ a, aAt: 0, landAt: undefined, seen: false });
  const turn = useRef<Group>(null);
  const spark = useRef<Group>(null);
  const shock = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null);
  const combo = useRef<HTMLSpanElement>(null);
  useFrame(() => drive({ scene, actions, playing, move, turn, spark, shock, combo }, body(), a));
  return (
    <>
      <group ref={turn} position-y={MID}>
        <group position-y={-MID}>
          <primitive object={scene} scale={SCALE} />
        </group>
        <Spark ref={spark} />
      </group>
      <mesh ref={shock} rotation-x={-Math.PI / 2} position-y={0.03} visible={false}>
        <ringGeometry args={[0.8, 1, 32]} />
        <meshBasicMaterial color={LOOKS.shock.color} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <Html position={[0, 2.75, 0]} center>
        <span ref={combo} style={{ display: 'none', whiteSpace: 'nowrap', fontWeight: 900, fontStyle: 'italic', fontSize: 22, color: LOOKS.comboHit.color, textShadow: '0 2px 0 #000, 0 0 6px #000' }} />
      </Html>
    </>
  );
}

type Moved = { a: Pose['a']; aAt: number; landAt: number | undefined; seen: boolean };
type Rig = {
  scene: Object3D;
  actions: Record<string, AnimationAction | null>;
  playing: RefObject<AnimationAction | null>;
  move: RefObject<Moved>;
  turn: RefObject<Group | null>;
  spark: RefObject<Group | null>;
  shock: RefObject<Mesh<BufferGeometry, MeshBasicMaterial> | null>;
  combo: RefObject<HTMLSpanElement | null>;
};

// One frame of a body (005 T013): poseOf picks the clip, a hit switches at once and the rest blends over blendMs. Attacks,
// flinches and one-shots are placed by their progress (action.time = t × length), so the tuning table sets their length.
// The file may lack a clip (playable). Then the hit looks: flash, squash, tumble and spark (body.ts).
function drive(r: Rig, { f, now, arena }: ReturnType<BodySource>, a: Pose['a']) {
  const m = r.move.current;
  // a changed: when it did, and when a jump came down (Land)
  if (!m.seen || m.a !== a) [m.landAt, m.aAt, m.a, m.seen] = [m.seen && m.a === 'jump' ? now : m.landAt, now, a, true];
  const out = poseOf(poseInput(f, { a, aAt: m.aAt, landAt: m.landAt, arena }, now), now, TUNING);
  const name = playable(out.clip, (n) => !!r.actions[n]);
  const action = name ? r.actions[name] : null;
  if (action && r.playing.current !== action) {
    const before = r.playing.current;
    action.reset().setLoop(LoopRepeat, Infinity).play();
    if (before && out.blendMs > 0) action.crossFadeFrom(before, out.blendMs / 1000, false);
    else before?.stop();
    r.playing.current = action;
  }
  if (action) {
    // While a hitstop holds the fighter nothing moves (004 FR-020), a loop included.
    action.paused = out.phase !== 'loop' || (!!f && now < f.stopUntil);
    if (out.phase !== 'loop') action.time = Math.min(out.t, 0.999) * action.getClip().duration;
  }
  const k = impactOf(f, now);
  (r.scene.userData.material as MeshStandardMaterial).emissiveIntensity = k.flash;
  r.scene.scale.set(SCALE * (1 + k.squash / 2), SCALE * (1 - k.squash), SCALE * (1 + k.squash / 2));
  if (r.turn.current) r.turn.current.rotation.x = k.tumble;
  if (r.spark.current) showSpark(r.spark.current, k);
  if (r.shock.current) showShock(r.shock.current, k.shock);
  if (r.combo.current) showCombo(r.combo.current, k.combo);
}

// The floor bounce's ring (LOOKS.shock): spreads from the feet and fades.
function showShock(m: Mesh<BufferGeometry, MeshBasicMaterial>, p: number | null) {
  m.visible = p !== null;
  if (p === null) return;
  m.scale.setScalar(LOOKS.shock.size * (0.2 + p));
  m.material.opacity = (1 - p) * 0.9;
}

// "N HIT" (LOOKS.comboHit): pops in big and settles. Written straight to the element, so the counter never re-renders the scene.
function showCombo(el: HTMLSpanElement, c: Impact['combo']) {
  el.style.display = c ? 'inline' : 'none';
  if (!c) return;
  const text = `${c.n} HIT`;
  if (el.textContent !== text) el.textContent = text;
  el.style.transform = `scale(${1 + (1 - c.pop) * 0.6})`;
}

// The hit spark (LOOKS.hit): a four-point star that flares and shrinks, and a ring that spreads and fades, facing the camera.
const RAYS = [0, 1, 2, 3].map((i) => (i * Math.PI) / 4);
function Spark({ ref }: { ref: Ref<Group> }) {
  const H = LOOKS.hit;
  return (
    <Billboard ref={ref} visible={false} position={[0, 0.05, 0.3]}>
      {RAYS.map((rz) => (
        <mesh key={rz} rotation-z={rz} name="ray">
          <planeGeometry args={[H.sparkSize * 0.16, H.sparkSize]} />
          <meshBasicMaterial color={H.sparkColor} transparent depthWrite={false} blending={AdditiveBlending} toneMapped={false} />
        </mesh>
      ))}
      <mesh name="ring">
        <ringGeometry args={[0.85, 1, 24]} />
        <meshBasicMaterial color={H.ringColor} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh name="ring2">
        <ringGeometry args={[0.9, 1, 24]} />
        <meshBasicMaterial color={H.ringColor} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </Billboard>
  );
}

// Each move's look (LOOKS.hit.kinds): the size and colour, a ring or none; up and down stretch the star into a streak along that way.
function showSpark(g: Group, k: Impact) {
  g.visible = k.spark !== null;
  if (k.spark === null) return;
  const p = k.spark;
  const K = LOOKS.hit.kinds[k.kind];
  const size = k.guarded ? 0.7 : K.size;
  const grow = p < 0.25 ? p / 0.25 : 1 - (p - 0.25) / 0.75; // flare out, then shrink to nothing
  const streak = !k.guarded && (k.kind === 'up' || k.kind === 'down');
  g.position.y = 0.05 + (streak ? (k.kind === 'up' ? 1 : -1) * p * 0.5 : 0);
  for (const o of g.children as Mesh<BufferGeometry, MeshBasicMaterial>[]) {
    if (o.name === 'ray') {
      // A streak keeps the upright ray long and thins the rest.
      const long = streak && o.rotation.z === 0 ? 2.2 : streak ? 0.4 : 1;
      o.scale.set((0.6 + grow * 0.8) * size, grow * (k.guarded ? 0.6 : 1.2) * size * long, 1);
      o.material.opacity = Math.min(1, grow * 1.5);
      o.material.color.set(k.guarded ? LOOKS.hit.guardColor : K.color);
    } else {
      o.visible = k.guarded || K.ring || o.name === 'ring';
      o.scale.setScalar(LOOKS.hit.sparkSize * size * (0.2 + p * (o.name === 'ring2' ? 1.4 : 0.9)));
      o.material.opacity = (1 - p) * 0.9 * (K.ring || k.guarded ? 1 : 0.5);
      o.material.color.set(k.guarded ? LOOKS.hit.guardColor : K.ring ? K.color : LOOKS.hit.ringColor);
    }
  }
}

// spec Edge Case: without the character file the room stays 3D and the name tags still show (the scene's boundary would drop to 2D).
class NoBody extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? null : this.props.children);
}

export const Character = ({ body = outside, ...props }: { look: Look; a: Pose['a']; body?: BodySource }) => (
  <NoBody>
    <Body {...props} body={body} />
  </NoBody>
);
useGLTF.preload(CHARACTER_URL); // FR-025: with the room's first models, before anyone else's look is known
