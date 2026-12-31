import { expect, it } from 'vitest';
import { partsText } from './projectText';

it.each([
  [['Base', 'Arm'], 'Base, Arm'],
  [['Base', '2'], 'Base, 2'],
  [['10', '2', '9'], 'Parts 2, 9, 10'],
  [['7'], 'Part 7'],
])('writes the parts %j as %s', (parts, text) => {
  expect(partsText(parts)).toBe(text);
});
