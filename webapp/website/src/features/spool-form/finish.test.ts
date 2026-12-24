import { describe, expect, it } from 'vitest';
import { finishFirst, withFinish } from './finish';

describe('finishFirst', () => {
  it('prefers the visually-defining finish over encoding order', () => {
    // A real tag lists tags in its own order; "glitter" is what a person
    // would call the finish, not "abrasive".
    expect(finishFirst(['contains_carbon_fiber', 'abrasive', 'glitter'])).toEqual([
      'glitter',
      'contains_carbon_fiber',
      'abrasive',
    ]);
  });

  it('leaves the order alone when none are about looks, and makes nothing up', () => {
    expect(finishFirst(['abrasive', 'blend'])).toEqual(['abrasive', 'blend']);
    expect(finishFirst([])).toEqual([]);
  });
});

describe('withFinish', () => {
  it('replaces one look with another', () => {
    expect(withFinish(['glitter', 'recycled'], 'matte')).toEqual(['matte', 'recycled']);
    expect(withFinish(['glitter', 'recycled'], '')).toEqual(['recycled']);
  });

  it('keeps what the filament is made of', () => {
    expect(withFinish(['contains_carbon_fiber', 'abrasive'], 'matte')).toEqual([
      'matte',
      'contains_carbon_fiber',
      'abrasive',
    ]);
  });
});
