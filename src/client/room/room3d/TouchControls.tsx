// T047: touch input (screens.md S3 모바일): joystick bottom left, jump bottom right. Camera drag is the canvas's own (Scene).
import { Joystick, VirtualButton } from 'ecctrl/input';
import { useEffect, useRef, type RefObject } from 'react';
import { pushOf, touchPush, withSide, type BrawlInput } from '../../brawl/input.ts';
import { t } from '../../i18n/t.ts';
import type { Dir } from '../../../core/brawl/moves.ts';
import type { BuildChoice } from './Scene.tsx';

const BUTTON = { width: 56, height: 56 }; // over 44 px (004 FR-035, 006 FR-027)
// 004 T024: skill buttons only in the arena; guard and roll ids are the Scene's skill controls.
const SKILLS = [
  { id: 'guard', label: 'brawl.guard', right: 176, bottom: 64 },
  { id: 'roll', label: 'brawl.roll', right: 176, bottom: 150 },
  // US5: the jump button is the air jump while flying.
  { id: 'recover', label: 'brawl.recover', right: 248, bottom: 150 },
] as const;
// 006 FR-004: the four move buttons, each pressed with a push up or down (R3); TouchControls sends them itself.
const MOVES = [
  { id: 'jab', label: 'brawl.jab', right: 32, bottom: 150 },
  { id: 'smash', label: 'brawl.smash', right: 104, bottom: 150 },
  { id: 'throw', label: 'brawl.throw', right: 104, bottom: 64 },
  { id: 'special', label: 'brawl.special', right: 248, bottom: 64 },
] as const;

// What the Scene shares with the touch buttons: my input, the swing flash, forward / back from the joystick now (side), and the
// crouch the guard button holds.
// flying: a smash let go while flying is not a release (PR #87 review), as for the PC keys.
export type Touch = { input: BrawlInput | null; flash: () => void; side: () => Dir; crouch: boolean; flying: boolean };

// 004 US3: block buttons, a row above the skills and the chat bar (bottom 232); kind and height show what is chosen.
const BUILDS = [
  { id: 'place', right: 32 },
  { id: 'break', right: 104 },
  { id: 'kind', right: 176 },
  { id: 'height', right: 248 },
] as const;
const buildLabel = (id: (typeof BUILDS)[number]['id'], b: BuildChoice) =>
  id === 'kind' ? t(`brawl.kind.${b.kind}`) : id === 'height' ? t(`brawl.height.${b.h}`) : t(id === 'place' ? 'brawl.place' : 'brawl.break');

const cap = (b: { right: number; bottom: number }) => ({ buttonWrapperStyle: { right: b.right, bottom: b.bottom, ...BUTTON }, buttonCapStyle: { color: '#1f1f1f' } });

// The VirtualButton captures the pointer on press, so its moves and release bubble up to this wrapper. It stops its pointerdown
// from bubbling, so the wrapper takes that one in the capture phase.
function MoveButton({ b, touchRef }: { b: (typeof MOVES)[number]; touchRef: RefObject<Touch> }) {
  const press = useRef<{ y: number; push: ReturnType<typeof touchPush> } | null>(null);
  // A release before the direction is known sends the press as none first, so a plain smash still charges then lets go.
  const release = () => {
    if (!press.current) return;
    press.current.push.end();
    press.current = null;
    if (b.id === 'smash' && !touchRef.current.flying) touchRef.current.input?.release('smash');
  };
  return (
    <div
      onPointerDownCapture={(e) => {
        // SC-002: the flash shows at the press; the move goes once its direction is known (R3).
        touchRef.current.flash();
        press.current = { y: e.clientY, push: touchPush(BUTTON.height, (d) => touchRef.current.input?.press(b.id, withSide(d, touchRef.current.side()))) };
      }}
      onPointerMove={(e) => press.current?.push.move(e.clientY - press.current.y)}
      onPointerUp={() => release()}
      onPointerCancel={() => release()}
    >
      <VirtualButton id={`move-${b.id}`} label={t(b.label)} {...cap(b)} />
    </div>
  );
}

export function TouchControls({ armed, build, touchRef }: { armed: boolean; build: BuildChoice; touchRef: RefObject<Touch> }) {
  const guardY = useRef<number | null>(null);
  // The guard button goes when I leave the arena, maybe mid-press with no pointerup: let go of its crouch (PR #122 review).
  useEffect(() => {
    if (armed) return;
    guardY.current = null;
    touchRef.current.crouch = false;
  }, [armed, touchRef]);
  if (!matchMedia('(pointer: coarse)').matches) return null;
  const crouch = (on: boolean) => {
    touchRef.current.crouch = on;
  };
  return (
    <>
      {/* Joystick does not pass ARIA props through, so the labelled box is ours and the joystick sits inside it. */}
      <div role="group" aria-label={t('room3d.joystick')} style={{ position: 'fixed', left: 16, bottom: 16, zIndex: 10 }}>
        <Joystick joystickWrapperStyle={{ position: 'relative' }} />
      </div>
      {/* 003 SC-003: ecctrl's default label is light grey on the light cap (contrast 1.4). */}
      <VirtualButton id="jump" label={t('room3d.jump')} buttonWrapperStyle={{ right: 32, bottom: 64 }} buttonCapStyle={{ color: '#1f1f1f' }} />
      {armed && MOVES.map((b) => <MoveButton key={b.id} b={b} touchRef={touchRef} />)}
      {armed &&
        SKILLS.map((b) =>
          b.id === 'guard' ? (
            // 006 FR-004: the guard button pushed down is a crouching guard while held.
            <div
              key={b.id}
              onPointerDownCapture={(e) => (guardY.current = e.clientY)}
              onPointerMove={(e) => guardY.current !== null && crouch(pushOf(e.clientY - guardY.current, BUTTON.height) === 'down')}
              onPointerUp={() => ((guardY.current = null), crouch(false))}
              onPointerCancel={() => ((guardY.current = null), crouch(false))}
            >
              <VirtualButton id={b.id} label={t(b.label)} {...cap(b)} />
            </div>
          ) : (
            <VirtualButton key={b.id} id={b.id} label={t(b.label)} {...cap(b)} />
          ),
        )}
      {armed && BUILDS.map((b) => <VirtualButton key={b.id} id={b.id} label={buildLabel(b.id, build)} {...cap({ right: b.right, bottom: 268 })} />)}
    </>
  );
}
