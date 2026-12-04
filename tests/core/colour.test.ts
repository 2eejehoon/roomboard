import { describe, expect, it } from 'vitest';
import { aces, ciede2000, hexRGB, lab, toLinear, type RGB } from './colour.ts';

// Sharma, Wu, Dalal (2005), table 1: test pairs with their published CIEDE2000.
const SHARMA: [RGB, RGB, number][] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
  [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
  [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
];

describe('ciede2000', () => {
  it.each(SHARMA)('%j vs %j is %f', (a, b, dE) => {
    expect(ciede2000(a, b)).toBeCloseTo(dE, 4);
    expect(ciede2000(b, a)).toBeCloseTo(dE, 4);
  });
});

describe('lab, aces', () => {
  it('white is L 100, black 0; grey has no hue', () => {
    lab([1, 1, 1]).forEach((v, i) => expect(v).toBeCloseTo([100, 0, 0][i]!, 2));
    expect(lab([0, 0, 0])[0]).toBe(0);
    const grey = lab(hexRGB('#808080').map(toLinear) as RGB);
    expect(Math.abs(grey[1]) + Math.abs(grey[2])).toBeLessThan(0.01);
  });

  it('ACES keeps black, rises monotonically and saturates', () => {
    expect(aces([0, 0, 0])[0]).toBeCloseTo(0, 3);
    expect(aces([0.5, 0.5, 0.5])[0]).toBeGreaterThan(aces([0.2, 0.2, 0.2])[0]);
    expect(aces([50, 50, 50])).toEqual([1, 1, 1]);
  });
});
