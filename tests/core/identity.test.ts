import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createChatFilter, parseWordList } from '../../src/core/chat-filter.ts';
import { ADJECTIVES, ANIMALS, nicknameFor } from '../../src/core/identity.ts';

// Deterministic v4-shaped keys so the spread check never flakes.
const keys = Array.from({ length: 1000 }, (_, i) => {
  const h = (i * 2654435761 + 12345).toString(16).padStart(12, '0').slice(-12);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(1, 4)}-8${h.slice(4, 7)}-${h}`;
});

describe('identity', () => {
  it('same key gives the same nickname (the look: tests/core/look.test.ts)', () => {
    for (const k of keys.slice(0, 20)) expect(nicknameFor(k)).toBe(nicknameFor(k));
  });

  it('nickname is "<adjective> <animal>"', () => {
    const [adj, animal] = nicknameFor(keys[0]).split(' ');
    expect(ADJECTIVES).toContain(adj);
    expect(ANIMALS).toContain(animal);
  });

  it('1,000 keys give at least 900 distinct nicknames', () => {
    expect(new Set(keys.map(nicknameFor)).size).toBeGreaterThanOrEqual(900);
  });

  it('no nickname contains a banned word', () => {
    const filter = createChatFilter(parseWordList(readFileSync(new URL('../../src/data/profanity-ko.txt', import.meta.url), 'utf8')));
    expect(new Set(ADJECTIVES).size).toBe(ADJECTIVES.length);
    expect(new Set(ANIMALS).size).toBe(ANIMALS.length);
    const bad = ADJECTIVES.flatMap((a) => ANIMALS.map((b) => `${a} ${b}`)).filter((n) => filter(n) !== n);
    expect(bad).toEqual([]);
  });
});

