// T046: other participants' avatars (Quaternius characters by avatarId), interpolated between their last two poses, nickname overhead.
import { Html, Line, useAnimations, useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Line2 } from 'three-stdlib';
import { MathUtils, Mesh, Vector3, type Group, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AVATAR_SKINS } from '../../../core/identity.ts';
import type { Pose } from '../../../core/room-session.ts';
import { damageColor } from '../../../core/brawl/feel.ts';
import type { Launch } from '../../../core/brawl/flight.ts';
import { TUNING } from '../../../core/brawl/tuning.ts';
import { t } from '../../i18n/t.ts';
import type { Vec3 } from '../../../core/themes.ts';
import { LOOKS } from '../../brawl/looks.ts';
import { flightOf, type BrawlState } from '../../brawl/store.ts';
import type { Peer } from '../../state/room-store.ts';

// shortcut: crouch (006 move.a) stands idle until the crouch look of 006 US4 lands.
const CLIPS: Record<Pose['a'], string> = { idle: 'Idle', walk: 'Walk', run: 'Run', jump: 'Jump', crouch: 'Idle' };
const AVATAR_SCALE = 0.5; // the Quaternius characters are 3.3 units tall; this makes them about 1.65 m
const MOVE_INTERVAL_MS = 200; // the sender's throttle (room-socket.ts), so one pose blends into the next just as it arrives

// Every mesh of a model casts a shadow and takes them (003 FR-002).
export function shadowed<T extends Object3D>(model: T): T {
  model.traverse((o) => {
    o.castShadow = o.receiveShadow = true;
  });
  return model;
}

// The skin material, painted with the avatar's skin colour (AVATAR_SKINS). Shared by every instance of the avatar, all the same colour.
function paintSkin(model: Object3D, color: string) {
  model.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of [o.material as Material | Material[]].flat()) if (m.name === 'Skin') (m as MeshStandardMaterial).color.set(color);
  });
}

export function Avatar({ avatarId, a }: { avatarId: string; a: Pose['a'] }) {
  const gltf = useGLTF(`/assets/characters/${avatarId}.glb`);
  // Skinned meshes need their own skeleton per instance; two peers can share an avatarId.
  const scene = useMemo(() => {
    const model = shadowed(clone(gltf.scene));
    const skin = AVATAR_SKINS[avatarId];
    if (skin) paintSkin(model, skin);
    return model;
  }, [gltf.scene, avatarId]);
  const { actions } = useAnimations(gltf.animations, scene);
  useEffect(() => {
    const action = actions[CLIPS[a]];
    action?.reset().fadeIn(0.2).play();
    return () => void action?.fadeOut(0.2);
  }, [actions, a]);
  return <primitive object={scene} scale={AVATAR_SCALE} />;
}

// 004: the % over a fighter in the arena, white → yellow → red (FR-022).
export function DamageLabel({ damage }: { damage: number }) {
  const color = LOOKS.damageText.colors[damageColor(damage, TUNING)];
  return (
    <Html position={[0, 2.3, 0]} center>
      <span style={{ whiteSpace: 'nowrap', padding: '2px 6px', borderRadius: 4, background: LOOKS.damageText.background, color, fontWeight: 700 }}>{damage}%</span>
    </Html>
  );
}

// 006 FR-023: "N HIT" over a fighter, read per frame (it goes by time, with no message), so Scene does not re-render for it.
export function ComboLabel({ shown }: { shown: () => number | null }) {
  const span = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    const el = span.current;
    if (!el) return;
    const n = shown();
    el.style.display = n === null ? 'none' : '';
    if (n !== null) el.textContent = t('brawl.comboHit', { n });
  });
  return (
    <Html position={[0, 2.7, 0]} center>
      <span ref={span} style={{ display: 'none', whiteSpace: 'nowrap', padding: '2px 6px', borderRadius: 4, background: LOOKS.damageText.background, color: LOOKS.comboHit.color, fontWeight: 700 }} />
    </Html>
  );
}

// 004 FR-021: the flight's own points from the start up to now, so every screen draws the same trail (FR-024). World space: put it
// outside the avatar's group. at: the step index now, read per frame (not React state, so Scene does not re-render).
export function Trail({ launch, blocks, at }: { launch: Launch; blocks: BrawlState['blocks']; at: () => number }) {
  const line = useRef<Line2>(null);
  const points = flightOf(launch, blocks).points;
  useFrame(() => {
    if (line.current) line.current.geometry.instanceCount = Math.max(0, Math.min(points.length - 1, at()));
  });
  return <Line ref={line} points={points} color={LOOKS.trail.color} lineWidth={LOOKS.trail.width} />;
}

// damage: null outside the arena. fly: the replayed knockback position while flying (004 R3), which wins over the poses.
// stopped: the attacker's hitstop (FR-020), when the avatar holds where it is.
type RemoteProps = { peer: Peer; damage: number | null; fly: () => Vec3 | null; stopped: () => boolean; combo: () => number | null };
export function RemoteAvatar({ peer, damage, fly, stopped, combo }: RemoteProps) {
  const group = useRef<Group>(null);
  const from = useRef({ p: new Vector3(...peer.p), r: peer.r, at: 0 });
  const to = useRef({ p: new Vector3(...peer.p), r: peer.r });
  const [x, y, z] = peer.p;
  // Mount pose only. Reactive position/rotation props would move the group on commit, before the effect reads it as `from`.
  const [start] = useState(() => ({ p: peer.p, r: peer.r }));

  useEffect(() => {
    const g = group.current;
    if (!g) return;
    from.current = { p: g.position.clone(), r: g.rotation.y, at: performance.now() };
    to.current = { p: new Vector3(x, y, z), r: peer.r };
  }, [x, y, z, peer.r]);

  // Priority -1: before the child Html's frame callback, which places the label from this group's matrix. At 0 the child (subscribed
  // first) runs first and the label trails a frame behind, so after one long frame it jumps although the avatar glided (T046, CI).
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const flying = fly();
    // A target's flight already holds launch.p through the hitstop; only the attacker stops where it is (PR #90 review).
    if (!flying && stopped()) {
      from.current = { p: g.position.clone(), r: g.rotation.y, at: performance.now() };
      return;
    }
    if (flying) {
      g.position.set(...flying);
      from.current = { p: g.position.clone(), r: g.rotation.y, at: performance.now() };
      return;
    }
    const k = Math.min(1, (performance.now() - from.current.at) / MOVE_INTERVAL_MS);
    g.position.lerpVectors(from.current.p, to.current.p, k);
    const turn = MathUtils.euclideanModulo(to.current.r - from.current.r + Math.PI, Math.PI * 2) - Math.PI; // shortest way round
    g.rotation.y = from.current.r + turn * k;
  }, -1);

  return (
    <group ref={group} position={start.p} rotation-y={start.r}>
      <Avatar avatarId={peer.avatarId} a={peer.a} />
      <Html position={[0, 1.9, 0]} center>
        <span style={{ whiteSpace: 'nowrap', padding: '2px 6px', borderRadius: 4, background: 'rgba(0,0,0,0.5)', color: 'white' }}>{peer.nickname}</span>
      </Html>
      {damage !== null && <DamageLabel damage={damage} />}
      {damage !== null && <ComboLabel shown={combo} />}
    </group>
  );
}
