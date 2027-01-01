import { describe, expect, it } from 'vitest';
import { mockModel } from '../../api/mock/projects';
import type { Bed, ProjectFile } from '../../api/types';
import { answerBed, bedChoices, chosenBeds, placeBeds } from './bedChoices';

const bed = (name: string, more: Partial<Bed> = {}): Bed => ({
  name,
  grams: [{ index: 1, grams: 50 }],
  printed: 0,
  ...more,
});
/** Three beds that all use the same filament, so only the name can tell. */
const file = (beds: Bed[] = []): ProjectFile => ({
  ...mockModel,
  bedCount: 3,
  filaments: [{ ...mockModel.filaments[0], onBeds: [1, 2, 3] }],
  beds,
});
const adding = (model: ProjectFile, ...added: Bed[]) => ({
  add: [],
  change: [{ id: model.id, beds: [...model.beds, ...added] }],
});

describe('bedChoices', () => {
  it('asks only when the name doesn’t tell', () => {
    const model = file();
    const changes = adding(model, bed('lamp_bed2.bgcode'), bed('renamed.bgcode'));
    expect(bedChoices(changes, [model])).toEqual([
      {
        id: 'bed-file-lamp-renamed.bgcode',
        name: 'renamed.bgcode',
        modelName: 'lamp.3mf',
        model: { fileId: 'file-lamp' },
        // The other one is bed 2.
        options: [
          { number: 1, filaments: 1 },
          { number: 3, filaments: 1 },
        ],
        likely: undefined,
      },
    ]);
    const single = { ...model, bedCount: 1 };
    expect(bedChoices(adding(single, bed('renamed.bgcode')), [single])).toEqual([]);
  });

  it('asks before it replaces another sliced file, and when told to', () => {
    const model = file([bed('old.bgcode', { number: 2 })]);
    const [choice] = bedChoices(adding(model, bed('lamp_bed2.bgcode')), [model]);
    expect(choice.likely).toBe(2);
    expect(choice.options[1]).toEqual({ number: 2, filaments: 1, replaces: 'old.bgcode' });

    const changes = adding(model, bed('lamp_bed3.bgcode'));
    expect(bedChoices(changes, [model])).toEqual([]);
    expect(bedChoices(changes, [model], new Set(['lamp_bed3.bgcode']))).toHaveLength(1);
  });

  it('starts with the only bed that’s left', () => {
    const model = file([bed('a', { number: 1 }), bed('b', { number: 3 })]);
    const choices = bedChoices(adding(model, bed('c')), [model]);
    expect([...chosenBeds(choices, new Map()).values()]).toEqual([2]);
  });

  it('also asks for a model that is new', () => {
    const { name, kind, bedCount, filaments, copies } = file();
    const added = { name, kind, bedCount, filaments, copies, printed: 0, replaces: [] };
    const changes = { add: [{ ...added, beds: [bed('renamed.bgcode')] }], change: [] };
    const [choice] = bedChoices(changes, []);
    expect(placeBeds(changes, [], new Map([[choice.id, 3]])).add[0].beds).toEqual([
      bed('renamed.bgcode', { number: 3 }),
    ]);
  });
});

it('gives a bed to one file only', () => {
  const model = file();
  const choices = bedChoices(adding(model, bed('a'), bed('b')), [model]);
  const [a, b] = choices.map(({ id }) => id);
  const first = answerBed(choices, new Map(), a, 1);
  const second = answerBed(choices, first, b, 1);
  expect([...chosenBeds(choices, second)]).toEqual([[b, 1]]);
  expect([...chosenBeds(choices, answerBed(choices, second, a, 2))]).toEqual([
    [a, 2],
    [b, 1],
  ]);
});

it('saves the bed, in the place of the sliced file it had', () => {
  const other = bed('other.bgcode', { number: 1 });
  const model = file([other, bed('old.bgcode', { number: 2, printed: 1 })]);
  const changes = adding(model, bed('renamed.bgcode'));
  const [{ id }] = bedChoices(changes, [model]);
  expect(placeBeds(changes, [model], new Map([[id, 2]])).change[0].beds).toEqual([
    other,
    // What was printed of the bed still is.
    bed('renamed.bgcode', { number: 2, printed: 1 }),
  ]);
});
