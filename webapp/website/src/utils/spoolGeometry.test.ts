import { describe, expect, it } from 'vitest';
import { FULL_RADIUS, HUB_RADIUS, scaleMarks, windingRadius } from './spoolGeometry';

describe('windingRadius', () => {
  it('runs from the hub to the full radius', () => {
    expect(windingRadius(0)).toBe(HUB_RADIUS);
    expect(windingRadius(1)).toBe(FULL_RADIUS);
  });

  it('halves the wound area, not the radius, at half weight', () => {
    const area = (r: number) => r ** 2 - HUB_RADIUS ** 2;
    expect(area(windingRadius(0.5))).toBeCloseTo(area(FULL_RADIUS) / 2);
  });

  it('clamps out-of-range fractions', () => {
    expect(windingRadius(-1)).toBe(HUB_RADIUS);
    expect(windingRadius(2)).toBe(FULL_RADIUS);
  });
});

describe('scaleMarks', () => {
  const labels = (netWeightG: number) => scaleMarks(netWeightG).map((mark) => mark.label);

  it('marks common spool sizes at round weights', () => {
    expect(labels(1000)).toEqual(['250', '500', '750', '1k']);
    expect(labels(750)).toEqual(['250', '500', '750']);
    expect(labels(3000)).toEqual(['1k', '2k', '3k']);
    expect(labels(5000)).toEqual(['2.5k', '5k']);
  });

  it('never goes past the net weight or four marks', () => {
    for (const net of [120, 200, 333, 800, 2300, 9999]) {
      const marks = scaleMarks(net);
      expect(marks.length).toBeLessThanOrEqual(4);
      expect(marks.every((mark) => mark.grams <= net)).toBe(true);
    }
  });

  it('has no marks for an unknown weight', () => {
    expect(scaleMarks(0)).toEqual([]);
  });
});
