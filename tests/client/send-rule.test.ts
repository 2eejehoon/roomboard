import { describe, expect, it } from 'vitest';
import { crouchSend, feetY, nextSend, onStorePose, resendAt } from '../../src/client/room/send-rule.ts';
import { THEMES } from '../../src/core/themes.ts';

// When the 3D scene sends my pose and with which anim (T045). null = send nothing this frame.
describe('nextSend', () => {
  it('sends nothing for physics at rest or settling, even when it bobs up and down', () => {
    expect(nextSend(false, false, [0, 0, 0])).toBe(null);
    expect(nextSend(false, false, [0.1, 2, 0])).toBe(null);
  });

  it('sends walk, run or jump while I drive the body', () => {
    expect(nextSend(true, false, [0, 0, 0])).toBe('walk');
    expect(nextSend(true, true, [3, 0, 2])).toBe('run');
    expect(nextSend(true, true, [1, 4, 0])).toBe('jump');
  });

  it('keeps sending leftover motion after I let go, then one idle', () => {
    expect(nextSend(false, true, [0.5, 0, 0])).toBe('walk');
    expect(nextSend(false, true, [0, -3, 0])).toBe('jump');
    expect(nextSend(false, true, [0.1, 0.2, 0])).toBe('idle');
  });
});

// A store pose I did not send (a correction, a new welcome). A jitter correction is a step or two behind me: keep my body and
// resend where I am, since it may have been my last move and nothing else would correct the server and the peers.
describe('onStorePose', () => {
  it('resends my pose for a correction a few run steps behind', () => {
    expect(onStorePose([0, 0, 4], [0, 0, 2])).toBe('resend');
  });

  it('moves the body when the store pose is far away, like a reconnect at the spawn', () => {
    expect(onStorePose([5, 0, -5], [0, 0, 4])).toBe('snap');
  });
});

// 004 R4 (PR #87 review): the room floor clamps my height at 0, but off the arena island I fall, so the server can see me drop
// below koY. Off the island I am outside the arena box too, so the clamp keys on the room's bounds, not the arena's.
describe('feetY', () => {
  const room = THEMES.cafe.bounds;
  it('clamps at 0 inside the room', () => {
    expect(feetY(-0.02, [1, -0.02, 2], room)).toBe(0);
  });
  it('does not clamp off the arena edge, which is outside both the room and the arena box', () => {
    expect(feetY(-3, [19.5, -3, 4.5], room)).toBe(-3);
    expect(feetY(0.5, [30, 0.5, 4.5], room)).toBe(0.5);
  });
});

// PR #122 review: the server ignores move.a during my hitstun (FR-003 edge case), so a crouch or stand-up sent before my stun
// ended may be lost; it goes again when the stun ends.
describe('resendAt', () => {
  it('resends a crouch change made before my hitstun ended, at its end; nothing otherwise', () => {
    expect(resendAt(1300, 1600)).toBe(1600);
    expect(resendAt(1600, 1600)).toBeNull();
    expect(resendAt(1700, 1600)).toBeNull();
    expect(resendAt(null, 1600)).toBeNull();
  });
});

// The 3D scene's crouch sends: every move while crouched says so, and any crouch move (not only a change) sent before my
// hitstun ended goes again at its end (PR #122 review: a crouch resent at landing, inside the stun, was dropped for good).
describe('crouchSend', () => {
  const base = { crouch: true, wasCrouched: true, sending: false, sentAt: null as number | null, stunUntil: 0, now: 1000 };
  it('sends crouch on the change, then nothing while still', () => {
    expect(crouchSend({ ...base, wasCrouched: false }, null)).toEqual({ anim: 'crouch', force: false, sentAt: 1000 });
    expect(crouchSend(base, null)).toEqual({ anim: null, force: false, sentAt: null });
  });

  it('a crouch resent at landing inside the stun (pose replaced, sending) goes again when the stun ends', () => {
    const landed = crouchSend({ ...base, sending: true, now: 380, stunUntil: 600 }, 'idle');
    expect(landed).toEqual({ anim: 'crouch', force: false, sentAt: 380 });
    expect(crouchSend({ ...base, sentAt: landed.sentAt, now: 599, stunUntil: 600 }, null).anim).toBeNull();
    expect(crouchSend({ ...base, sentAt: landed.sentAt, now: 600, stunUntil: 600 }, null)).toEqual({ anim: 'crouch', force: true, sentAt: 600 });
    expect(crouchSend({ ...base, sentAt: 600, now: 700, stunUntil: 600 }, null).anim).toBeNull();
  });

  it('standing up: idle once on the change, and again (forced) if it was inside the stun', () => {
    const up = crouchSend({ ...base, crouch: false, now: 300, stunUntil: 600 }, null);
    expect(up).toEqual({ anim: 'idle', force: false, sentAt: 300 });
    expect(crouchSend({ ...base, crouch: false, wasCrouched: false, sentAt: 300, now: 600, stunUntil: 600 }, null)).toEqual({ anim: 'idle', force: true, sentAt: null });
    expect(crouchSend({ ...base, crouch: false, wasCrouched: false, now: 600 }, 'walk')).toEqual({ anim: 'walk', force: false, sentAt: null });
  });
});
