// When the 3D scene sends my pose (T045), kept out of the renderer so it is tested without WebGL (constitution IV).
// My input starts the sends; leftover motion (sliding, mid-air) keeps them going, then one idle. Resting physics sends nothing.
import type { Pose } from '../../core/room-session.ts';
import type { Bounds, Vec3 } from '../../core/themes.ts';

export function nextSend(driving: boolean, wasSending: boolean, [vx, vy, vz]: Vec3): Pose['a'] | null {
  // Thresholds, not zero: ecctrl slows down exponentially and its float spring bobs.
  const speed = Math.hypot(vx, vz);
  const falling = Math.abs(vy) > 0.5;
  if (!driving && !(wasSending && (speed > 0.2 || falling))) return wasSending ? 'idle' : null;
  return falling ? 'jump' : speed > 3 ? 'run' : 'walk';
}

// The server ignores move.a during my hitstun (006 FR-003 edge case): a crouch change sent before my stun ended may be lost,
// so it goes again at the stun's end (PR #122 review). Server times; null = nothing to resend.
export const resendAt = (changedAt: number | null, stunUntil: number) => (changedAt !== null && changedAt < stunUntil ? stunUntil : null);

// The 3D scene's crouch on top of nextSend (`next`): every move while crouched says so (the server takes the crouch from the
// last move.a, 006 R3), standing up sends idle once, and any of these sent before my stun ended goes again at its end
// (resendAt): a crouch resent at a landing inside the stun was dropped for good otherwise (PR #122 review). Server times.
type Crouch = { crouch: boolean; wasCrouched: boolean; sending: boolean; sentAt: number | null; stunUntil: number; now: number };
export function crouchSend({ crouch, wasCrouched, sending, sentAt, stunUntil, now }: Crouch, next: Pose['a'] | null) {
  const again = resendAt(sentAt, stunUntil);
  const force = again !== null && now >= again;
  const anim = crouch ? (!wasCrouched || sending || force ? 'crouch' : null) : wasCrouched || force ? (next ?? 'idle') : next;
  return { anim, force, sentAt: anim === 'crouch' || crouch !== wasCrouched ? now : force ? null : sentAt };
}

// A store pose I did not send: a correction or a new welcome. The server rejects a move that arrives too soon after the last
// one (validateMove times arrivals), so network jitter can bring a correction a step or two behind me. Snapping back would
// rubber-band me mid-run; the server takes my next move instead, so resend where I am (the rejected move may have been my last).
// Only a far pose (a reconnect at the spawn, a real divergence) moves the body.
const SNAP_M = 3; // a run send covers about 1 m
export const onStorePose = (body: Vec3, target: Vec3): 'snap' | 'resend' =>
  Math.hypot(body[0] - target[0], body[1] - target[1], body[2] - target[2]) > SNAP_M ? 'snap' : 'resend';

// 004 R4: the feet stay at 0 or above on the room floor; off the arena island they fall, so the server sees the drop below koY.
export const feetY = (y: number, [x, , z]: Vec3, { min, max }: Bounds) => (x >= min[0] && x <= max[0] && z >= min[2] && z <= max[2] ? Math.max(0, y) : y);
