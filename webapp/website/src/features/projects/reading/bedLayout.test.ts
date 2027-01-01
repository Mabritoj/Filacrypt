import { expect, it } from 'vitest';
import { bedFinder } from './bedLayout';
import { Settings } from './settings';

const MK4 = 'bed_shape = 0x0,250x0,250x210,0x210';
const bedAt = (x: number, y: number, settings = MK4) => bedFinder(new Settings(settings))({ x, y });

it('finds the bed of a part in a PrusaSlicer project', () => {
  // These two are where PrusaSlicer 2.9 put them.
  expect(bedAt(102.04, 70.3)).toBe(1);
  expect(bedAt(459.72, 94.16)).toBe(2);
  expect(bedAt(544.19, 132.44, 'bed_shape = 0x0,300x0,300x275,0x275')).toBe(2);
});

it('counts the beds in a square that grows', () => {
  const rows = [2, 1, 0].map((row) =>
    [0, 1, 2].map((column) => bedAt(125 + column * 347.95, 105 + row * 307.95)),
  );
  expect(rows).toEqual([
    [7, 8, 9],
    [3, 4, 6],
    [1, 2, 5],
  ]);
});

it('works for a bed with its middle at zero', () => {
  const round = 'bed_shape = 90x0,0x90,-90x0,0x-90';
  expect(bedAt(0, 0, round)).toBe(1);
  expect(bedAt(256, 0, round)).toBe(2);
});

it('says nothing about a part before the first bed, or without a bed', () => {
  expect(bedAt(-200, 10)).toBeUndefined();
  expect(bedAt(10, 10, '')).toBeUndefined();
  expect(bedAt(NaN, 10)).toBeUndefined();
});
