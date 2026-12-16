// T008 (006 R3): the room DO keeps each participant in its socket attachment. Cloudflare: "Maximum serialized size is 16,384 bytes"
// (https://developers.cloudflare.com/durable-objects/best-practices/websockets/, WebSocket.serializeAttachment). The value goes
// through the structured clone algorithm, so node:v8 serialize (V8's ValueSerializer, as workerd uses) measures it. A core test:
// the worker test pool has no nodejs_compat, so node:v8 is not there.
import { serialize } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { newFighter, type Fighter } from '../../../src/core/brawl/fighter.ts';
import { TUNING as t } from '../../../src/core/brawl/tuning.ts';
import { ADJECTIVES, ANIMALS } from '../../../src/core/identity.ts';
import type { Participant } from '../../../src/core/room-session.ts';

// room-do.ts `Attachment` (not imported: the root tsconfig has no worker Env types).
type Attachment = { peerId: string; connectedAt: number; participant: Participant | null };

const LIMIT = 16_384;
const longest = (xs: readonly string[]) => xs.reduce((a, b) => (b.length > a.length ? b : a));
const big = 1_763_400_000_123.456;
const odd = 999.9999999999999;

describe('socket attachment size (R3)', () => {
  it('the largest attachment (every fighter field set, a flight with g, long values) stays under the limit', () => {
    const fighter: Fighter = {
      ...newFighter(big, t),
      damage: odd,
      stamina: 99.99999999999999,
      staminaAt: big,
      stunUntil: big,
      invulnUntil: big,
      readyAt: big,
      chain: { step: 3, at: big },
      holdAt: big,
      guarding: true,
      guardPressedAt: big,
      inputDir: [0.7071067811865476, -0.7071067811865475],
      airJumps: 1,
      airRecovers: 1,
      chaseUntil: big,
      chaseTarget: 'p_'.padEnd(32, 'x'),
      flight: { t: big, p: [43.99, 11.99, 23.99], v: [-123.456, 98.765, -45.678], s: 456.789, cause: 'bounce', g: 1.85 },
      outsideAt: big,
      knockedOutAt: big,
      crouching: true,
      gauge: 299.99999999999994,
      combo: { n: 8, real: 8, until: big, closedAt: big, capped: true, launches: 1, bounces: 1, airHits: 7, spiked: true },
    };
    // Every Fighter key is set above, so a new field must be added here too.
    expect(Object.keys(fighter).sort()).toEqual(Object.keys(newFighter(0, t)).sort());
    const attachment: Attachment = {
      peerId: 'p_'.padEnd(32, 'x'),
      connectedAt: big,
      participant: {
        peerId: 'p_'.padEnd(32, 'x'),
        nickname: `${longest(ADJECTIVES)} ${longest(ANIMALS)}`,
        look: [0, 0, 0, 0, 0, 0, 0, 0],
        channel: 99,
        pose: { p: [43.123456, 11.123456, 23.123456], r: -3.14, a: 'crouch' },
        lastMoveAt: big,
        fighter,
      },
    };
    const size = serialize(attachment).length;
    expect(size).toBeLessThan(LIMIT);
  });
});
