import { expect, it } from 'vitest';
import { bedsFor } from './useReadBeds';

const filament = (index: number, onBeds?: number[]) => ({ index, parts: [], onBeds });
const saved = { bedCount: 2, filaments: [filament(1), filament(1), filament(2)] };

it('matches filaments by their place, also after a color change', () => {
  const filaments = [filament(2, [2]), filament(1, [1]), filament(1, [1, 2])];
  expect(bedsFor(saved, { bedCount: 2, filaments })).toEqual([[1], [1, 2], [2]]);
});

it('gives nothing when it isn’t known for every filament', () => {
  const filaments = [filament(1, [1]), filament(1, [2]), filament(2)];
  expect(bedsFor(saved, { bedCount: 2, filaments })).toBeNull();
  expect(bedsFor(saved, { bedCount: 2, filaments: filaments.slice(0, 2) })).toBeNull();
});

it('gives nothing when the file has another number of beds', () => {
  const filaments = [filament(1, [1]), filament(1, [1]), filament(2, [2])];
  expect(bedsFor(saved, { bedCount: 3, filaments })).toBeNull();
});
