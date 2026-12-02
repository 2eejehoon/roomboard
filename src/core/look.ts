// 005 FR-010·012, research R4: a person's look, derived from the device key on the server like the nickname, so the client cannot
// choose it and a reconnect gets the same one. The counts and colours are style.json's, the file the character generator reads.
import style from '../../scripts/characters/style.json' with { type: 'json' };
import { hash } from './identity.ts';

const P = style.palette;
// The order is the look's index order (and the protocol's `look` array).
export const LOOK_SLOTS = [
  { name: 'skin', count: P.skin.length },
  { name: 'hairStyle', count: style.hairStyles.length },
  { name: 'hairColor', count: P.hair.length },
  { name: 'topShape', count: style.topShapes.length },
  { name: 'topColor', count: P.top.length },
  { name: 'bottom', count: P.bottom.length },
  { name: 'trim', count: P.trim.length },
  { name: 'eye', count: P.eye.length },
] as const;
export type Look = readonly number[];

export const lookFor = (deviceKey: string): Look => LOOK_SLOTS.map(({ name, count }) => hash(`look|${name}|${deviceKey}`) % count);

export type Slot = (typeof style.slots)[number];
const dim = (hex: string, k: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;

// The colour of every vertex-colour slot (style.json "slots") for this look; the top shape decides its zones' colours.
export function colorsOf([skin, , hairColor, topShape, topColor, bottom, trim, eye]: Look): Record<Slot, string> {
  const c: Record<string, string> = {
    skin: P.skin[skin],
    hair: P.hair[hairColor],
    top: P.top[topColor],
    bottom: P.bottom[bottom],
    ...P.trim[trim],
    eye: P.eye[eye],
    irisdark: dim(P.eye[eye], 0.45),
    white: P.fixed.white,
    ink: P.fixed.ink,
    lash: P.fixed.lash,
    mouth: P.fixed.mouth,
  };
  for (const [zone, slot] of Object.entries(style.topShapes[topShape])) if (zone !== 'name') c[zone] = c[slot];
  return c as Record<Slot, string>;
}
