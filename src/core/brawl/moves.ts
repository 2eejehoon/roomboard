// Direction + button → move (006 FR-001·002·005·006, data-model "기술 표"). The input column of the table, nothing else.
import type { Tuning } from './tuning.ts';

export type Button = 'jab' | 'smash' | 'throw' | 'special';
export type Dir = 'none' | 'fwd' | 'back' | 'up' | 'down';
export type MoveId = keyof Tuning['skills'];

const BRANCH = { fwd: 'push', up: 'rise', down: 'lowSweep' } as const;
const JABS = ['jab1', 'jab2', 'jab3'] as const;
export const isBranch = (id: MoveId | null) => Object.values(BRANCH).some((b) => b === id);
// The chain's next hit after `step` (FR-005): the next jab or a branch, which skip readyAt. The screen sends it early by this too.
export const chainsOn = (step: number, id: MoveId | null) => step > 0 && (id === JABS[step] || isBranch(id));

// chain: the jab step just landed if the next one is still in time (FR-005), else 0. null: no such move (nothing happens).
export function moveOf(button: Button, dir: Dir, airborne: boolean, chain: number): MoveId | null {
  if (airborne) {
    if (button === 'jab') return 'airJab';
    if (button === 'smash') return dir === 'up' ? 'airLauncher' : dir === 'down' ? 'spike' : 'airSmash';
    if (button === 'special') return dir === 'up' ? null : 'dash';
    return null;
  }
  if (button === 'smash') return dir === 'up' ? 'launcher' : dir === 'down' ? 'sweep' : 'smash';
  if (button === 'throw') return 'throw';
  if (button === 'special') return dir === 'up' ? 'quake' : 'dash';
  // After the 2nd and 3rd hit a direction branches; the 4th hit is only a branch (FR-006).
  if (chain >= JABS.length - 1 && dir !== 'none' && dir !== 'back') return BRANCH[dir];
  if (dir === 'down') return 'lowKick';
  return JABS[chain % JABS.length];
}
