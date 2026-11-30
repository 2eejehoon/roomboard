import { describe, expect, it } from 'vitest';
import { frameStats, perfShown, perfText } from '../../src/client/room/room3d/perf.ts';

// 007 FR-016: ?perf shows the frame times (p50, p95) and the draw calls and triangles, from the page itself.
describe('?perf', () => {
  it('is shown only with perf in the query', () => {
    expect(perfShown('?perf')).toBe(true);
    expect(perfShown('?a=1&perf=1')).toBe(true);
    expect(perfShown('')).toBe(false);
    expect(perfShown('?perfx')).toBe(false);
  });

  it('p50 and p95 of the frame gaps', () => {
    const gaps = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100 ms
    expect(frameStats(gaps)).toEqual({ p50: 51, p95: 96 });
    expect(frameStats([])).toEqual({ p50: 0, p95: 0 });
  });

  it('reads as one Korean line', () => {
    expect(perfText({ p50: 16.7, p95: 33.4 }, { calls: 12, triangles: 34567 })).toBe('프레임 p50 17ms · p95 33ms · 드로우 12 · 삼각형 34.6k');
  });
});
