// 007 FR-016, research R8: ?perf shows frame times and the renderer's own counts on the device itself, for the reference phone
// on a preview. Nothing is stored or sent.
import { t } from '../../i18n/t.ts';

export const perfShown = (search: string) => new URLSearchParams(search).has('perf');

const pct = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
export function frameStats(gaps: number[]) {
  const sorted = [...gaps].sort((a, b) => a - b);
  return { p50: pct(sorted, 0.5), p95: pct(sorted, 0.95) };
}

export const perfText = ({ p50, p95 }: { p50: number; p95: number }, { calls, triangles }: { calls: number; triangles: number }) =>
  t('perf.line', { p50: Math.round(p50), p95: Math.round(p95), calls, tris: triangles < 1000 ? triangles : `${(triangles / 1000).toFixed(1)}k` });
