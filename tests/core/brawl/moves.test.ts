// T005 (006 FR-001·002·005·006): direction + button → move (data-model "기술 표").
import { describe, expect, it } from 'vitest';
import { moveOf } from '../../../src/core/brawl/moves.ts';

const dirs = ['none', 'fwd', 'back', 'up', 'down'] as const;

describe('moveOf on the ground', () => {
  it.each([
    ['jab', 'none', 'jab1'],
    ['jab', 'down', 'lowKick'],
    ['smash', 'none', 'smash'],
    ['smash', 'up', 'launcher'],
    ['smash', 'down', 'sweep'],
    ['throw', 'none', 'throw'],
    ['special', 'none', 'dash'],
    ['special', 'up', 'quake'],
  ] as const)('%s + %s → %s', (button, dir, move) => {
    expect(moveOf(button, dir, false, 0)).toBe(move);
  });

  it('fwd and back are the same as no direction outside a chain branch', () => {
    for (const button of ['jab', 'smash', 'throw', 'special'] as const)
      for (const d of ['fwd', 'back'] as const) expect(moveOf(button, d, false, 0), `${button} ${d}`).toBe(moveOf(button, 'none', false, 0));
  });

  it('the jab chain: the step after the one landed; up + jab outside a branch is a plain jab', () => {
    expect(moveOf('jab', 'none', false, 1)).toBe('jab2');
    expect(moveOf('jab', 'none', false, 2)).toBe('jab3');
    expect(moveOf('jab', 'up', false, 0)).toBe('jab1');
    // After the 1st hit there is no branch yet (FR-006: after the 2nd and 3rd).
    expect(moveOf('jab', 'fwd', false, 1)).toBe('jab2');
    expect(moveOf('jab', 'down', false, 1)).toBe('lowKick');
  });

  it('after the 2nd and 3rd hit, fwd / up / down + jab branch; after the 3rd, no direction starts a new jab1', () => {
    for (const step of [2, 3]) {
      expect(moveOf('jab', 'fwd', false, step)).toBe('push');
      expect(moveOf('jab', 'up', false, step)).toBe('rise');
      expect(moveOf('jab', 'down', false, step)).toBe('lowSweep');
      expect(moveOf('jab', 'back', false, step)).toBe(step === 2 ? 'jab3' : 'jab1');
    }
    expect(moveOf('jab', 'none', false, 3)).toBe('jab1');
    // Other buttons ignore the chain.
    expect(moveOf('smash', 'up', false, 3)).toBe('launcher');
  });
});

describe('moveOf in the air', () => {
  it.each([
    ['jab', 'none', 'airJab'],
    ['jab', 'down', 'airJab'],
    ['jab', 'up', 'airJab'],
    ['smash', 'none', 'airSmash'],
    ['smash', 'up', 'airLauncher'],
    ['smash', 'down', 'spike'],
    ['special', 'none', 'dash'],
    ['special', 'down', 'dash'],
  ] as const)('%s + %s → %s', (button, dir, move) => {
    expect(moveOf(button, dir, true, 0)).toBe(move);
  });

  it('no throw and no quake in the air (null: nothing happens, no gauge spent)', () => {
    for (const d of dirs) expect(moveOf('throw', d, true, 0), d).toBeNull();
    expect(moveOf('special', 'up', true, 0)).toBeNull();
  });

  it('the ground chain does not branch in the air', () => {
    expect(moveOf('jab', 'fwd', true, 2)).toBe('airJab');
  });
});
