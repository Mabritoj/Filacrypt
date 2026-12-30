import { expect, it } from 'vitest';
import { CLOSE_COLOR, colorDistance, colorName } from './color';

/** Real filaments, by the color their maker gives. */
const FILAMENTS = {
  'Jet Black': '#17171a',
  'Galaxy Black': '#26272f',
  'Soft Black': '#2b2b2b',
  Anthracite: '#4a4a4d',
  'Silver Gray': '#a9abb0',
  'Light Gray': '#c8c8c8',
  'Pearl White': '#eceae2',
  Natural: '#ece6d6',
  Navy: '#101c3d',
  Royal: '#1f3f9e',
  Azure: '#2f78c4',
  'Prusa Orange': '#fe6e31',
  Terracotta: '#b5533c',
  Lipstick: '#b0151f',
  Gold: '#c9962f',
  Lime: '#8ed13f',
  Green: '#35a853',
};

/** Which of them pass for a color, nearest first. */
const closeTo = (hex: string) =>
  Object.entries(FILAMENTS)
    .map(([name, color]) => ({ name, distance: colorDistance(hex, color) }))
    .filter(({ distance }) => distance <= CLOSE_COLOR)
    .sort((a, b) => a.distance - b.distance)
    .map(({ name }) => name);

it.each([
  ['black', '#000000', ['Jet Black', 'Galaxy Black', 'Soft Black']],
  ['white', '#ffffff', ['Pearl White', 'Natural', 'Light Gray']],
  ['orange', '#e8621d', ['Prusa Orange']],
  ['red', '#c22f2f', ['Lipstick']],
  ['gray', '#808080', ['Silver Gray', 'Anthracite']],
  ['yellow', '#f5c400', []],
])('finds what passes for %s', (_name, hex, expected) => {
  expect(closeTo(hex)).toEqual(expected);
});

it('sees no difference between a color and itself, and the most between black and white', () => {
  expect(colorDistance('#e8621d', '#E8621D')).toBe(0);
  expect(colorDistance('#000000', '#ffffff')).toBeCloseTo(100, 0);
});

it.each([
  ['#000000', 'Black'],
  ['#26272F', 'Black'],
  ['#808080', 'Gray'],
  ['#ffffff', 'White'],
  ['#6b4226', 'Brown'],
  ['#ff0000', 'Red'],
  ['#ff8000', 'Orange'],
  ['#ffff00', 'Yellow'],
  ['#0000ff', 'Blue'],
  ['#101c3d', 'Blue'],
  ['#6cb8e6', 'Light blue'],
  ['#800080', 'Purple'],
])('calls %s %s', (hex, name) => {
  expect(colorName(hex)).toBe(name);
});
