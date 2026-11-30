import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUDGET } from '../bench/perf-scene/budget.ts';

// 007 research R7: the budget numbers live in budget.ts; each entry names its row in the spec's "성능 예산" table and every
// number in it is written in that row (60000 may be 60k, 2000 may be 2,000).
const spec = readFileSync(new URL('../../specs/007-self-made-map/spec.md', import.meta.url), 'utf8');
const rows = spec.split('\n').filter((l) => l.startsWith('| '));

describe('scene budget matches the spec table', () => {
  it.each(Object.entries(BUDGET))('%s', (_, { row, ...numbers }) => {
    const line = rows.find((l) => l.startsWith(`| ${row} |`));
    expect(line, `spec table has no row "${row}"`).toBeDefined();
    for (const [key, n] of Object.entries(numbers)) {
      const written = [String(n), n.toLocaleString('en'), ...(n % 1000 ? [] : [`${n / 1000}k`])];
      expect(line!.split('|')[2], `${row} ${key}`).toMatch(new RegExp(`(^|[^\\d,])(${written.join('|')})(?!\\d|,\\d)`));
    }
  });
});
