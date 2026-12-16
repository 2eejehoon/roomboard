// T046: other participants' avatars (005 Character by look), interpolated between their last two poses, nickname overhead.
import { Html, Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import type { Line2 } from 'three-stdlib';
import type { BufferGeometry, Mesh, MeshBasicMaterial } from 'three';
import { MathUtils, Vector3, type Group, type Object3D } from 'three';
import { damageColor } from '../../../core/brawl/feel.ts';
import type { Launch } from '../../../core/brawl/flight.ts';
import { TUNING } from '../../../core/brawl/tuning.ts';
import type { Vec3 } from '../../../core/themes.ts';
import { LOOKS } from '../../brawl/looks.ts';
import { Character, type BodySource } from './Character.tsx';
import { flightOf, type BrawlState } from '../../brawl/store.ts';
import type { Peer } from '../../state/room-store.ts';

const MOVE_INTERVAL_MS = 200; // the sender's throttle (room-socket.ts), so one pose blends into the next just as it arrives

// Every mesh of a model casts a shadow and takes them (003 FR-002).
export function shadowed<T extends Object3D>(model: T): T {
  model.traverse((o) => {
    o.castShadow = o.receiveShadow = true;
  });
  return model;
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

// A floor bounce's ring (LOOKS.shock), in world space where the spike drove the body into the floor (launch.p), spreading and fading.
// progress: 0..1 now, or null when none shows (body.ts impactOf().shock), read per frame.
export function Shock({ launch, progress }: { launch: Launch; progress: () => number | null }) {
  const ring = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null);
  useFrame(() => {
    const m = ring.current;
    const p = progress();
    if (!m) return;
    m.visible = p !== null;
    if (p === null) return;
    m.scale.setScalar(LOOKS.shock.size * (0.2 + p));
    m.material.opacity = (1 - p) * 0.9;
  });
  return (
    <mesh ref={ring} position={[launch.p[0], launch.p[1] + 0.03, launch.p[2]]} rotation-x={-Math.PI / 2} visible={false}>
      <ringGeometry args={[0.8, 1, 40]} />
      <meshBasicMaterial color={LOOKS.shock.color} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

// damage: null outside the arena. fly: the replayed knockback position while flying (004 R3), which wins over the poses.
// stopped: the attacker's hitstop (FR-020), when the avatar holds where it is.
// body: what the character reads each frame for its clip and hit looks (005 T013).
export function RemoteAvatar({ peer, damage, fly, stopped, body }: { peer: Peer; damage: number | null; fly: () => Vec3 | null; stopped: () => boolean; body?: BodySource }) {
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
      <Character look={peer.look} a={peer.a} body={body} />
      <Html position={[0, 1.9, 0]} center>
        <span style={{ whiteSpace: 'nowrap', padding: '2px 6px', borderRadius: 4, background: 'rgba(0,0,0,0.5)', color: 'white' }}>{peer.nickname}</span>
      </Html>
      {damage !== null && <DamageLabel damage={damage} />}
    </group>
  );
}
