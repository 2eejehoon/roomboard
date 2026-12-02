import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TUNING } from '../../../src/core/brawl/tuning.ts';

// The data-model "조정표" tables of 004 and 006: their key columns name every TUNING entry (FR-030, R7; 006 FR-025).
// `{a, b}` expands, `*` and `<기술 id>` are every skill of the 006 skill table, `cost?` only the skills with a cost.
const read = (path: string) => readFileSync(new URL(`../../../specs/${path}/data-model.md`, import.meta.url), 'utf8');
const section = (doc: string, heading: string) => doc.split(`\n${heading}`)[1].split(/\n##+ /)[0];
const rows = (table: string) =>
  table
    .split('\n')
    .filter((l) => l.startsWith('| ') && !l.startsWith('| spec') && !l.startsWith('| id') && !l.startsWith('|---'))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const ticks = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const numbers = (cell: string) => [...cell.replaceAll('−', '-').matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0]));

const doc004 = read('004-knockback-brawl');
const doc006 = read('006-skills-combos');
const doc005 = read('005-own-characters');
// 006 "기술 표": one row per skill (some rows name several ids), columns as in the header below.
const skillRows = rows(section(doc006, '### 기술 표')).map((cells) => ({ ids: ticks(cells[0]), cells }));
const SKILLS = skillRows.flatMap((r) => r.ids);
const COLUMNS = ['ids', 'input', 'height', 'area', 'damage', 'base', 'growth', 'angleDeg', 'reach', 'cooldownMs', 'combo', 'tier', 'cost'] as const;
const withCost = skillRows.filter((r) => r.cells[COLUMNS.indexOf('cost')] !== '').flatMap((r) => r.ids);

const expand = (key: string): string[] => {
  const brace = key.match(/\{([^}]*)\}/);
  if (brace) return brace[1].split(',').flatMap((part) => expand(key.replace(brace[0], part.trim())));
  if (key.includes('*') || key.includes('<기술 id>')) return SKILLS.flatMap((s) => expand(key.replace(/\*|<기술 id>/, s)));
  if (key.endsWith('?')) return withCost.includes(key.split('.')[1]) ? [key.slice(0, -1)] : [];
  return [key];
};
const tableRows = [...rows(section(doc004, '## 조정표')), ...rows(section(doc006, '## 조정표')), ...rows(section(doc005, '## 조정표'))];
const docKeys = [...new Set(tableRows.flatMap((cells) => ticks(cells[1]).flatMap(expand)))].sort();

// Arrays are values (a range, a cell, a list of cells), not further keys.
const leaves = (o: object, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? leaves(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

describe('TUNING', () => {
  it('has exactly the keys of the data-model table', () => {
    expect(docKeys.length).toBeGreaterThan(40);
    expect(leaves(TUNING).sort()).toEqual(docKeys);
  });

  it('holds the spec and research R12 initial values', () => {
    // spec "맨손 기술" table; reach and cooldown from R12.
    const jab = { damage: 3, base: 1, growth: 0.1, angleDeg: 0, reach: 1.2, cooldownMs: 350 };
    expect(TUNING.skills).toMatchObject({
      jab1: jab,
      jab2: jab,
      jab3: { damage: 5, base: 4, growth: 0.5, angleDeg: 30, reach: 1.2, cooldownMs: 350 },
      smash: { damage: [12, 22], base: 6, growth: 1.2, angleDeg: 35, reach: 1.4, cooldownMs: 800 },
      throw: { damage: 10, base: 5, growth: 0.9, angleDeg: 45, reach: 1, cooldownMs: 600 },
    });
    expect(TUNING).toMatchObject({
      reachSlack: 0.3,
      weight: 100,
      weightBase: 100,
      hitstunMsPerStrength: 40,
      hitstunMaxMs: 300, // precedent 2026-11-18-hitstun-cap
      guard: { reduction: 0.8, arcDeg: 120 },
      roll: { invulnMs: 300, stamina: 15 },
      stamina: { max: 100, perSec: 10 },
      jabChainMs: 400,
      smashChargeMs: 1000,
      respawnMs: 3000,
      hitstop: { minMs: 30, maxMs: 150, msPerStrength: 4, finisherStrength: 30 },
      damageColor: { yellowFrom: 50, redFrom: 100 },
      block: { size: 1, hp: { dirt: 1, stone: 4 } },
      wall: { breakAt: { dirt: 3, stone: 10 }, bounce: 0.5, damagePerStrength: 0.5, techWindowMs: 200 },
      steerMaxDeg: 15,
      air: { jumps: 1, recovers: 1, jumpSpeed: 8, recoverSpeed: 12 },
      gravity: 20,
      koDepth: 10,
      match: { stocks: 3, limitMs: 300_000 },
      speedPerStrength: 0.6,
      blockRate: 4,
      stepMs: 1000 / 60,
      groundFriction: 6,
      damageMax: 999,
      jabSteps: 3,
      precision: { p: 2, v: 3 },
      msPerSec: 1000,
      degPerHalfTurn: 180,
      arena: { size: [24, 12, 24], origin: [20, 0, 0], starts: [[4, 1, 4], [19, 1, 4], [4, 1, 19], [19, 1, 19]], exit: [0, 1, 12] },
    });
  });

  it('jab cooldown plus the shortest hitstop outlasts the hitstun cap, so a jabbed fighter can answer (FR-012, US1-7)', () => {
    expect(TUNING.skills.jab1.cooldownMs + TUNING.hitstop.minMs).toBeGreaterThan(TUNING.hitstunMaxMs);
  });

  it('holds the 006 initial values of the tuning table (data-model "조정표에 더하는 항목")', () => {
    const rows006 = rows(section(doc006, '## 조정표')).filter((cells) => !cells[1].includes('<기술 id>'));
    expect(rows006.length).toBeGreaterThan(15);
    const get = (key: string) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], TUNING);
    for (const cells of rows006) {
      const keys = ticks(cells[1]).flatMap(expand);
      // A row's initial values are its first numbers, in key order ("180(좌우 90°)" is one value).
      expect(keys.map(get), cells[1]).toEqual(numbers(cells[2]).slice(0, keys.length));
    }
  });

  it('holds the 006 skill table (data-model "기술 표"); "004" cells keep the 004 values above', () => {
    expect(SKILLS).toEqual(Object.keys(TUNING.skills));
    for (const { ids, cells } of skillRows) {
      for (const id of ids) {
        const skill = TUNING.skills[id as keyof typeof TUNING.skills] as Record<string, unknown>;
        const want = (col: (typeof COLUMNS)[number]) => cells[COLUMNS.indexOf(col)];
        expect([skill.height, skill.area], id).toEqual([want('height'), want('area')]);
        expect(String(skill.combo), id).toBe(want('combo'));
        expect(skill.tier, id).toBe(Number(want('tier')));
        expect(skill.cost, id).toBe(want('cost') === '' ? undefined : Number(want('cost')));
        for (const col of ['damage', 'base', 'growth', 'angleDeg', 'reach', 'cooldownMs'] as const)
          if (want(col) !== '004') expect(skill[col], `${id}.${col}`).toBe(numbers(want(col))[0]);
      }
    }
  });

  it('combo hitstun decays as round(600 × 0.9^(n−1)) and the FR-011 jab timings hold', () => {
    const c = TUNING.combo;
    const stun = (n: number) => Math.round(c.stunMaxMs * c.decay ** (n - 1));
    expect([1, 2, 3, 4, 5, 6, 7].map(stun)).toEqual([600, 540, 486, 437, 394, 354, 319]);
    const jab = TUNING.skills.jab1.cooldownMs;
    // The next jab of a chain lands 350 after the last, inside the 3rd hit's 486 (a true combo).
    expect(jab).toBeLessThan(stun(3));
    // After the 4th hit (a finisher, hitstop 150) a new jab1 comes 150 + 350 = 500 later, past the 4th hit's 437: the chain breaks.
    expect(TUNING.hitstop.maxMs + jab).toBe(500);
    expect(TUNING.hitstop.maxMs + jab).toBeGreaterThan(stun(4));
  });
});
