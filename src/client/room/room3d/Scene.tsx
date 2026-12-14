// T045: the 3D room (screens.md S3 3D 화면). RoomPage loads this only through React.lazy, so three, R3F and Rapier stay out
// of the entry chunk. The scene reads the store and sends my pose; the server and the store own every room rule.
import { CameraControls, KeyboardControls, useGLTF, useKeyboardControls, useProgress } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { CuboidCollider, Physics, RigidBody } from '@react-three/rapier';
import { Ecctrl, type EcctrlHandle } from 'ecctrl';
import { useButtonStore, useJoystickStore } from 'ecctrl/input';
import { TimeControl } from 'ecctrl/time';
import { memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Euler, Object3D, PerspectiveCamera, type DirectionalLight, type Mesh } from 'three';
import type { BrawlMessage } from '../../../core/brawl/brawl-session.ts';
import { facingDir } from '../../../core/brawl/knockback.ts';
import { inArena } from '../../../core/brawl/arena.ts';
import type { Look as CharacterLook } from '../../../core/look.ts';
import type { Pose } from '../../../core/room-session.ts';
import { THEMES, type Bounds, type Look, type RoomObject, type Vec3 } from '../../../core/themes.ts';
import { t } from '../../i18n/t.ts';
import type { RoomStore } from '../../state/room-store.ts';
import { BLOCK_KINDS, createBrawlInput, cycle, flashTimer, HEIGHTS, SKILL_KEYS, skillDir, type BrawlInput } from '../../brawl/input.ts';
import { impactOf } from '../../brawl/body.ts';
import { LOOKS } from '../../brawl/looks.ts';
import { flightPosition, fovKick, serverNow, shakeOffset, stopped } from '../../brawl/store.ts';
import { readShake } from '../../device.ts';
import { TUNING } from '../../../core/brawl/tuning.ts';
import { Arena, ARENA, Entrance } from './Arena.tsx';
import { drawn, fitShadow, SHADOW, shadowArea } from './lights.ts';
import { frameStats, perfShown, perfText } from './perf.ts';
import { crouchSend, feetY, nextSend, onStorePose } from '../send-rule.ts';
import { Character, type BodySource } from './Character.tsx';
import { DamageLabel, RemoteAvatar, shadowed, Shock, Trail } from './RemoteAvatar.tsx';
import { TouchControls, type Touch } from './TouchControls.tsx';
import { swingsShown } from '../../test-hooks.ts';

type Move = (p: Vec3, r: number, a: Pose['a'], d?: [number, number], force?: boolean) => void;
type Brawl = (msg: BrawlMessage) => void;
type Control = 'forward' | 'backward' | 'leftward' | 'rightward' | 'jump' | 'run' | 'recover' | 'up' | 'down' | Skill | Build;
// 004 US3 (FR-015a): block keys, also the touch buttons' ids.
type Build = 'place' | 'break' | 'kind' | 'height';
const BUILDS: Build[] = ['place', 'break', 'kind', 'height'];
export type BuildChoice = { kind: (typeof BLOCK_KINDS)[number]; h: (typeof HEIGHTS)[number] };
// 004 T023: skill keys, also the touch buttons' ids (TouchControls).
type Skill = 'jab' | 'smash' | 'throw' | 'special' | 'guard' | 'roll';
const SKILLS: Skill[] = ['jab', 'smash', 'throw', 'special', 'guard', 'roll'];
// 006: on a touch screen only guard and roll come through the button store; the four move buttons go through TouchControls,
// which reads the push direction (FR-004).
const TOUCHED = new Set<Skill>(['guard', 'roll']);

const KEYS: { name: Control; keys: string[] }[] = [
  { name: 'forward', keys: ['ArrowUp', 'KeyW'] },
  { name: 'backward', keys: ['ArrowDown', 'KeyS'] },
  { name: 'leftward', keys: ['ArrowLeft', 'KeyA'] },
  { name: 'rightward', keys: ['ArrowRight', 'KeyD'] },
  { name: 'jump', keys: ['Space'] },
  { name: 'run', keys: ['Shift'] },
  // US5 (FR-029): while flying, jump is the air jump and E the recovery.
  { name: 'recover', keys: ['KeyE'] },
  // 006 R3: the four buttons and the held up and down (C also crouches).
  ...(['jab', 'smash', 'throw', 'special', 'up', 'down'] as const).map((name) => ({ name, keys: [SKILL_KEYS[name]] })),
  { name: 'guard', keys: ['KeyI'] },
  { name: 'roll', keys: ['KeyU'] },
  { name: 'place', keys: ['KeyF'] },
  { name: 'break', keys: ['KeyR'] },
  { name: 'kind', keys: ['KeyT'] },
  { name: 'height', keys: ['KeyG'] },
];
// Ecctrl's body origin is the capsule centre: half height 0.3 + radius 0.3 + float height 0.2 (its defaults) above the feet.
// The protocol's p is the feet.
const FEET = 0.8;
const euler = new Euler(0, 0, 0, 'YXZ');
const STILL = Object.fromEntries(KEYS.map((k) => [k.name, false])) as Record<Control, boolean>;

// T107: the Claude app's in-app browser dragged the page under the joystick and flashed white. The joystick takes touches as
// pointer events, which cannot cancel a drag, so touchmove on the 3D controls is cancelled here; the page behind is the sky.
function HoldPage({ sky }: { sky: string }) {
  useEffect(() => {
    const hold = (e: TouchEvent) => {
      if (e.target instanceof Element && e.target.closest('canvas, #ecctrl-joystick, #ecctrl-virtual-button')) e.preventDefault();
    };
    document.addEventListener('touchmove', hold, { passive: false });
    document.documentElement.style.backgroundColor = sky;
    return () => {
      document.removeEventListener('touchmove', hold);
      document.documentElement.style.backgroundColor = '';
    };
  }, [sky]);
  return null;
}

// memo: RoomPage re-renders on every store change, including my own pose each frame; store and move never change.
export default memo(function Scene({ store, move, brawl }: { store: RoomStore; move: Move; brawl: Brawl }) {
  const room = useSyncExternalStore(store.subscribe, () => store.getState().room);
  const peers = useSyncExternalStore(store.subscribe, () => store.getState().peers);
  const myLook = useSyncExternalStore(store.subscribe, () => store.getState().you?.look);
  const fighters = useSyncExternalStore(store.subscribe, () => store.getState().brawl.fighters);
  const diff = useSyncExternalStore(store.subscribe, () => store.getState().brawl.blocks);
  const armed = useSyncExternalStore(store.subscribe, () => !!store.getState().you && inArena(ARENA, store.getState().you!.p));
  const matchRunning = useSyncExternalStore(store.subscribe, () => !!store.getState().brawl.match);
  const [build, setBuild] = useState<BuildChoice>({ kind: 'dirt', h: 0 });
  const touchRef = useRef<Touch>({ input: null, flash: () => {}, side: () => 'none', crouch: false, flying: false });
  if (!room || !myLook) return null;
  const { themeId, objects } = room.roomData;
  const { look, bounds } = THEMES[themeId];
  const show = drawn(armed, matchRunning);
  const perf = perfShown(location.search);
  return (
    <>
      <HoldPage sky={look.sky} />
      <Canvas style={{ position: 'fixed', inset: 0, zIndex: -1, touchAction: 'none' }} camera={{ fov: 60 }} dpr={[1, 1.5]} shadows>
        <Suspense fallback={null}>
          <Lights look={look} area={shadowArea(bounds, armed ? ARENA : null)} />
          <color attach="background" args={[look.sky]} />
          {look.kind === 'outdoor' && <fog attach="fog" args={[look.sky, look.fog.near, look.fog.far]} />}
          {/* Ecctrl pushes its float spring once per rendered frame, so physics steps once per frame too, at most 1/30 s:
              several fixed steps per frame bounce, and one long step blows the spring up. A slow device runs in slow motion. */}
          <Physics paused>
            <TimeControl maxDelta={1 / 30} />
            <group visible={show.room}>
              <Floor bounds={bounds} look={look} />
              <Entrance cell={THEMES[themeId].arenaEntrance} />
              {objects.map((o) => (
                <Furniture key={o.id} object={o} />
              ))}
            </group>
            <group visible={show.arena}>
              <Arena diff={diff} />
            </group>
            <KeyboardControls map={KEYS}>
              <Me store={store} move={move} brawl={brawl} look={myLook} build={build} setBuild={setBuild} touchRef={touchRef} />
            </KeyboardControls>
          </Physics>
          {peers.map((p) => (
            <RemoteAvatar
              key={p.peerId}
              peer={p}
              damage={inArena(ARENA, p.p) ? (fighters[p.peerId]?.damage ?? 0) : null}
              fly={() => flightPosition(store.getState().brawl, p.peerId, Date.now())}
              body={bodyOf(store, p.peerId)}
              stopped={() => stopped(store.getState().brawl, p.peerId, Date.now())}
            />
          ))}
          {Object.entries(fighters).map(([peerId, f]) =>
            f?.launch ? (
              <Trail key={peerId} launch={f.launch} blocks={diff} at={() => Math.round((serverNow(store.getState().brawl, Date.now()) - f.launch!.t) / TUNING.stepMs)} />
            ) : null,
          )}
          {Object.entries(fighters).map(([peerId, f]) =>
            f?.launch?.cause === 'bounce' ? (
              <Shock key={`shock-${peerId}`} launch={f.launch} progress={() => impactOf(store.getState().brawl.fighters[peerId], serverNow(store.getState().brawl, Date.now())).shock} />
            ) : null,
          )}
          {perf && <PerfProbe />}
        </Suspense>
      </Canvas>
      <Progress />
      {perf && <p id="perf" style={{ position: 'fixed', left: 0, bottom: 0, margin: 0, padding: '2px 8px', background: 'rgb(255 255 255 / 0.85)', font: '12px monospace', pointerEvents: 'none' }} />}
      <TouchControls armed={armed} build={build} touchRef={touchRef} />
      {/* Touch screens show the choice on the kind and height buttons. */}
      {armed && !matchMedia('(pointer: coarse)').matches && <BuildLabel build={build} />}
    </>
  );
});

// What F places and R breaks (FR-015a), in the corner the centred chat leaves free, on the same light surface.
function BuildLabel({ build }: { build: BuildChoice }) {
  return (
    <p style={{ position: 'fixed', right: 16, bottom: 16, margin: 0, padding: '4px 12px', borderRadius: 8, background: 'rgb(255 255 255 / 0.85)' }}>
      {t('brawl.kind', { kind: t(`brawl.kind.${build.kind}`) })} · {t('brawl.height', { h: t(`brawl.height.${build.h}`) })}
    </p>
  );
}

// FR-016: the last 120 frame gaps and what the renderer drew, written into the line every 30 frames (no React render).
function PerfProbe() {
  const gaps = useRef<number[]>([]);
  const last = useRef(0);
  const frame = useRef(0);
  useFrame(({ gl }) => {
    const now = performance.now();
    if (last.current) gaps.current = [...gaps.current.slice(-119), now - last.current];
    last.current = now;
    const out = ++frame.current % 30 === 0 && document.getElementById('perf');
    if (out) out.textContent = perfText(frameStats(gaps.current), gl.info.render);
  });
  return null;
}

function Progress() {
  const { active, progress } = useProgress();
  // 003 FR-009: on the header's light surface, since the scene behind it can be any colour.
  const surface = { background: 'rgb(255 255 255 / 0.85)', width: 'fit-content', margin: '0 auto', padding: '8px 16px', borderRadius: 8 };
  return active ? (
    <p role="status" style={surface}>
      {t('room3d.loading', { n: Math.round(progress) })}
    </p>
  ) : null;
}

// 003 research R1·R2: the theme's sun (the only shadow caster) and sky/ground light. No reflection environment: the matte
// low-poly models barely show one, and drei's light-panel Environment cost mobile T045 its idle. 007 R4: the shadow covers where I am.
function Lights({ look, area }: { look: Look; area: Bounds }) {
  const { target, position, half, far } = fitShadow(area, look.sun.direction);
  // The shadow camera aims at target.matrixWorld, which only updates for an object in the scene.
  const [aim] = useState(() => new Object3D());
  // R3F sets the shadow camera's sides but does not rebuild its projection from them.
  const sun = useRef<DirectionalLight>(null);
  useLayoutEffect(() => sun.current?.shadow.camera.updateProjectionMatrix(), [half, far]);
  const mapSize = matchMedia('(pointer: coarse)').matches ? SHADOW.mapSize.touch : SHADOW.mapSize.pointer;
  return (
    <>
      <hemisphereLight args={[look.ambient.sky, look.ambient.ground, look.ambient.intensity]} />
      <primitive object={aim} position={target} />
      <directionalLight
        ref={sun}
        position={position}
        color={look.sun.color}
        intensity={look.sun.intensity}
        castShadow
        shadow-mapSize={[mapSize, mapSize]}
        shadow-bias={SHADOW.bias}
        shadow-normalBias={SHADOW.normalBias}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-camera-far={far}
        target={aim}
      />
    </>
  );
}

// Floor plus walls on the theme bounds, so physics keeps me inside the area the server accepts. Indoor themes show those walls;
// each is drawn from the inside only, so a camera that swings out past one still sees the room through it (research R3).
function Floor({ bounds: { min, max }, look }: { bounds: Bounds; look: Look }) {
  const [w, h, d] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const [cx, cz] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  const walls: [Vec3, number, number][] = [
    [[cx, h / 2, min[2]], 0, w],
    [[cx, h / 2, max[2]], Math.PI, w],
    [[min[0], h / 2, cz], Math.PI / 2, d],
    [[max[0], h / 2, cz], -Math.PI / 2, d],
  ];
  return (
    <RigidBody type="fixed" colliders={false}>
      <mesh rotation-x={-Math.PI / 2} position={[cx, 0, cz]} receiveShadow>
        <planeGeometry args={look.kind === 'outdoor' ? [w * 4, d * 4] : [w, d]} />
        <meshStandardMaterial color={look.floor} />
      </mesh>
      {look.kind === 'indoor' &&
        walls.map(([position, rotationY, width]) => (
          <mesh key={rotationY} position={position} rotation-y={rotationY} receiveShadow>
            <planeGeometry args={[width, h]} />
            <meshStandardMaterial color={look.wall} />
          </mesh>
        ))}
      <CuboidCollider args={[w / 2, 0.5, d / 2]} position={[cx, -0.5, cz]} />
      <CuboidCollider args={[0.5, h / 2, d / 2]} position={[min[0] - 0.5, h / 2, cz]} />
      <CuboidCollider args={[0.5, h / 2, d / 2]} position={[max[0] + 0.5, h / 2, cz]} />
      <CuboidCollider args={[w / 2, h / 2, 0.5]} position={[cx, h / 2, min[2] - 0.5]} />
      <CuboidCollider args={[w / 2, h / 2, 0.5]} position={[cx, h / 2, max[2] + 0.5]} />
    </RigidBody>
  );
}

// roomData.objects: assetId names the GLB, collider "box" becomes a fixed box collider around the model.
function Furniture({ object: o }: { object: RoomObject }) {
  const { scene } = useGLTF(`/assets/models/${o.assetId}.glb`);
  const model = useMemo(() => shadowed(scene.clone()), [scene]); // Scene re-renders on every peer move
  return (
    <RigidBody type="fixed" colliders={o.collider === 'box' ? 'cuboid' : false} position={o.position} rotation={[0, o.rotationY, 0]} scale={o.scale ?? 1}>
      <primitive object={model} />
    </RigidBody>
  );
}

// 005 T013: what a body reads each frame, from the store (a peer id, or a getter for mine, which a welcome may change).
function bodyOf(store: RoomStore, peerId: string | (() => string | undefined)): BodySource {
  return () => {
    const { brawl: b, you, peers } = store.getState();
    const id = typeof peerId === 'string' ? peerId : peerId();
    const p = you && id === you.peerId ? you.p : peers.find((q) => q.peerId === id)?.p;
    return { f: id ? b.fighters[id] : undefined, now: serverNow(b, Date.now()), arena: !!p && inArena(ARENA, p) };
  };
}

// The held direction for move.d: where my body is heading, on the ground plane.
function facing(v: { x: number; z: number }): [number, number] | null {
  const n = Math.hypot(v.x, v.z);
  return n > 0.1 ? [v.x / n, v.z / n] : null;
}

type MeProps = { store: RoomStore; move: Move; brawl: Brawl; look: CharacterLook; build: BuildChoice; setBuild: (b: BuildChoice) => void; touchRef: RefObject<Touch> };
function Me({ store, move, brawl, look, build, setBuild, touchRef }: MeProps) {
  const choice = useRef(build);
  useEffect(() => {
    choice.current = build;
  });
  const ecctrl = useRef<EcctrlHandle>(null);
  const flash = useRef<Mesh>(null);
  const [swing] = useState(() => flashTimer(LOOKS.swing.durationMs));
  const pressed = useRef<Partial<Record<Skill | Build | 'jump' | 'recover', boolean>>>({});
  const input = useRef<BrawlInput | null>(null);
  useEffect(() => {
    const i = createBrawlInput({
      send: brawl,
      serverNow: () => serverNow(store.getState().brawl, Date.now()),
      readyAt: () => store.getState().brawl.readyAt,
      show: () => swing.show(performance.now()),
    });
    input.current = i;
    touchRef.current.input = i;
    touchRef.current.flash = () => swing.show(performance.now());
    // Forward / back as the PC keys get it: the move against my facing (006 R3).
    touchRef.current.side = () => {
      const h = ecctrl.current;
      return h ? skillDir({ up: false, down: false, move: facing(h.currLinVel), facing: facingDir(euler.setFromQuaternion(h.currQuat).y) }) : 'none';
    };
    return () => i.dispose();
  }, [store, brawl, swing, touchRef]);
  const damage = useSyncExternalStore(store.subscribe, () => {
    const { you, brawl: b } = store.getState();
    return you && inArena(ARENA, you.p) ? (b.fighters[you.peerId]?.damage ?? 0) : null;
  });
  const camera = useRef<CameraControls>(null);
  const [subKeys, getKeys] = useKeyboardControls<Control>();
  // Presses that went down since the last frame: a tap shorter than one frame (a slow phone, CI's software 3D) still counts once.
  const taps = useRef({ keys: new Set<string>(), buttons: new Set<string>() });
  useEffect(() => {
    const down = (into: Set<string>, now: Record<string, boolean>, before: Record<string, boolean>) => {
      for (const k in now) if (now[k] && !before[k]) into.add(k);
    };
    const offKeys = subKeys((now, before) => down(taps.current.keys, now, before));
    const offButtons = useButtonStore.subscribe((now, before) => down(taps.current.buttons, now.buttons, before.buttons));
    return () => {
      offKeys();
      offButtons();
    };
  }, [subKeys]);
  const a = useSyncExternalStore(store.subscribe, () => store.getState().you?.a ?? 'idle');
  const [mine] = useState(() => bodyOf(store, () => store.getState().you?.peerId));
  // The `you` my own sends produced. Any other `you` (correction, a new welcome, the E2E hook) moves the body if it is far off, or else resends my pose.
  const own = useRef(store.getState().you);
  const sending = useRef(false);
  const crouched = useRef(false);
  // Server time of my last crouch send, until it is known to have landed outside my hitstun (crouchSend).
  const crouchAt = useRef<number | null>(null);
  const [[x, y, z]] = useState(() => store.getState().you?.p ?? [0, 0, 0]);
  const fov = useRef<number | null>(null); // the view's own fov, before any finisher kick

  useFrame(({ camera: view }) => {
    const h = ecctrl.current;
    if (!h || !camera.current) return;
    // T074: while the chat input has focus the movement keys are letters (screens.md S3 3D).
    const tapped = (set: Set<string>) => Object.fromEntries([...set.values()].map((k) => [k, true]));
    const keys = document.activeElement instanceof HTMLInputElement ? STILL : { ...getKeys(), ...tapped(taps.current.keys) };
    const buttons: Record<string, boolean> = { ...useButtonStore.getState().buttons, ...tapped(taps.current.buttons) };
    taps.current.keys.clear();
    taps.current.buttons.clear();
    const stick = useJoystickStore.getState().joysticks.default;
    const jump = keys.jump || !!buttons.jump;
    h.setMovement({ ...keys, jump, joystick: { x: stick.x, y: stick.y } });
    // FR-023: a strong hit shakes the view unless this device turned it off.
    const shake = shakeOffset(store.getState().brawl, Date.now(), readShake());
    const jolt = () => (Math.random() * 2 - 1) * shake;
    camera.current.moveTo(h.currPos.x + jolt(), h.currPos.y + 0.6 + jolt(), h.currPos.z + jolt(), false);
    // A finisher narrows the view for a beat (LOOKS.finish), off with the shaking.
    if (view instanceof PerspectiveCamera) {
      fov.current ??= view.fov;
      const want = fov.current - fovKick(store.getState().brawl, Date.now(), readShake());
      if (view.fov !== want) {
        view.fov = want;
        view.updateProjectionMatrix();
      }
    }
    if (flash.current) {
      const on = swing.visible(performance.now());
      if (import.meta.env.DEV && on && !flash.current.visible) swingsShown.push(performance.now());
      flash.current.visible = on;
    }

    const you = store.getState().you;
    // 004: while I fly the server owns my position and the store replays it (FR-031); knocked out, I just fall.
    const fly = you && flightPosition(store.getState().brawl, you.peerId, Date.now());
    // A smash let go while flying or outside the arena is not a release (PR #87 review): forget the press.
    if (fly || !(you && inArena(ARENA, you.p))) pressed.current.smash = false;
    touchRef.current.flying = !!fly;
    // FR-020: my own hitstop as the attacker holds me too (a target is held by its flight).
    if (you && !fly && stopped(store.getState().brawl, you.peerId, Date.now())) {
      h.setMovement(STILL);
      h.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    // FR-007: right after my launcher really launched someone, a jump from the ground is the chase jump the server aims.
    const chase = store.getState().brawl;
    if (!fly && you && jump && !pressed.current.jump && serverNow(chase, Date.now()) <= chase.chaseUntil) brawl({ t: 'air', k: 'jump' });
    if (!fly) pressed.current.jump = jump;
    if (fly) {
      for (const k of ['jump', 'recover'] as const) {
        const down = k === 'jump' ? jump : !!keys.recover || !!buttons.recover;
        if (down && !pressed.current[k]) brawl({ t: 'air', k });
        pressed.current[k] = down;
      }
      h.body.setTranslation({ x: fly[0], y: fly[1] + FEET, z: fly[2] }, true);
      h.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      own.current = you;
      return;
    }
    // 006 FR-003: crouching while C (or the guard button pushed down) is held, standing still.
    const crouch = !!you && inArena(ARENA, you.p) && (!!keys.down || touchRef.current.crouch);
    if (crouch) {
      h.setMovement(STILL);
      h.body.setLinvel({ x: 0, y: h.currLinVel.y, z: 0 }, true);
    }
    if (you && inArena(ARENA, you.p)) {
      const yaw = euler.setFromQuaternion(h.currQuat).y;
      for (const k of SKILLS) {
        const down = !!keys[k] || (TOUCHED.has(k) && !!buttons[k]);
        if (down === !!pressed.current[k]) continue;
        pressed.current[k] = down;
        const i = input.current;
        if (!i) break;
        if (k === 'guard') i.guard(down);
        else if (k === 'roll') {
          if (down) i.roll(facing(h.currLinVel) ?? [0, 0]);
        } else if (down) i.press(k, skillDir({ up: !!keys.up, down: !!keys.down, move: facing(h.currLinVel), facing: facingDir(yaw) }));
        else if (k === 'smash') i.release(k);
      }
      for (const k of BUILDS) {
        const down = !!keys[k] || !!buttons[k];
        if (down === !!pressed.current[k]) continue;
        pressed.current[k] = down;
        if (!down) continue;
        const { kind, h } = choice.current;
        if (k === 'place') brawl({ t: 'block', op: 'place', kind, h });
        else if (k === 'break') brawl({ t: 'block', op: 'break', h });
        else setBuild(k === 'kind' ? { kind: cycle(BLOCK_KINDS, kind), h } : { kind, h: cycle(HEIGHTS, h) });
      }
    }
    if (you && you !== own.current) {
      own.current = you;
      if (onStorePose([h.currPos.x, h.currPos.y - FEET, h.currPos.z], you.p) === 'snap') {
        h.body.setTranslation({ x: you.p[0], y: you.p[1] + FEET, z: you.p[2] }, true);
        h.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        return;
      }
      sending.current = true; // nextSend sends where I am, then idle
    }
    const v = h.currLinVel;
    const driving = !crouch && (keys.forward || keys.backward || keys.leftward || keys.rightward || jump || stick.active);
    // The crouch rides on nextSend and goes again after my hitstun if the server may have dropped it (crouchSend).
    const b = store.getState().brawl;
    const now = serverNow(b, Date.now());
    const state = { crouch, wasCrouched: crouched.current, sending: sending.current, sentAt: crouchAt.current, stunUntil: b.stunUntil, now };
    const { anim, force, sentAt } = crouchSend(state, nextSend(driving, sending.current, [v.x, v.y, v.z]));
    [crouchAt.current, crouched.current] = [sentAt, crouch];
    if (!anim) return;
    sending.current = anim !== 'idle' && anim !== 'crouch';
    const r = euler.setFromQuaternion(h.currQuat).y;
    const p: Vec3 = [h.currPos.x, h.currPos.y - FEET, h.currPos.z];
    const themeId = store.getState().room?.roomData.themeId;
    move([p[0], themeId ? feetY(p[1], p, THEMES[themeId].bounds) : p[1], p[2]], r, anim, driving ? (facing(v) ?? undefined) : undefined, force);
    own.current = store.getState().you;
  });

  return (
    <>
      <CameraControls ref={camera} makeDefault minDistance={3} maxDistance={8} distance={5} polarAngle={1.1} />
      <Ecctrl ref={ecctrl} position={[x, y + FEET, z]}>
        <group position-y={-FEET}>
          <Character look={look} a={a} body={mine} />
          <mesh ref={flash} position={[0, 1, 0.6]} visible={false}>
            <sphereGeometry args={[LOOKS.swing.size]} />
            <meshBasicMaterial color={LOOKS.swing.color} />
          </mesh>
          {damage !== null && <DamageLabel damage={damage} />}
        </group>
      </Ecctrl>
    </>
  );
}
