import { expect, it } from 'vitest';
import { mockModel, mockSliced } from '../../api/mock/projects';
import type { ProjectFile } from '../../api/types';
import { LIMITS } from '../../utils/limits';
import { planChanges, questionsAbout, type ReadFile } from './additions';

const model = (name: string, more: Partial<ReadFile> = {}): ReadFile => ({
  name,
  kind: 'model',
  bedCount: 1,
  filaments: [{ index: 1, colorHex: '#000000', materialType: 'PLA', parts: ['Base'] }],
  ...more,
});
const sliced = (name: string, grams = 50, index = 1): ReadFile => ({
  name,
  kind: 'sliced',
  bedCount: 1,
  filaments: [{ index, colorHex: '#000000', materialType: 'PLA', parts: [], grams }],
});

/** The plan with every question answered the same. */
function plan(read: ReadFile[], files: ProjectFile[], isYes: boolean) {
  const questions = questionsAbout(read, files);
  const yes = new Set(isYes ? questions.map(({ id }) => id) : []);
  return planChanges(read, files, questions, yes);
}

const asked = (read: ReadFile[], files: ProjectFile[] = []) =>
  questionsAbout(read, files).map((question) =>
    question.kind === 'belongs'
      ? `${question.name} from ${question.modelName}`
      : `${question.name} again`,
  );

it('adds files that have nothing to do with each other without asking', () => {
  const content = new Blob(['shapes']);
  const read = [model('vase.3mf', { model: content }), sliced('hook.gcode')];
  expect(asked(read, [mockModel])).toEqual([]);
  expect(plan(read, [], true)).toEqual({
    add: [
      expect.objectContaining({ name: 'vase.3mf', kind: 'model', beds: [], copies: 1 }),
      expect.objectContaining({
        name: 'hook.gcode',
        kind: 'sliced',
        beds: [{ name: 'hook.gcode', grams: [{ index: 1, grams: 50 }], printed: 0 }],
      }),
    ],
    models: [content, undefined],
    change: [],
  });
});

it('asks if a sliced file was made from a model, by its name and filaments', () => {
  const files = [model('lamp.3mf'), model('lamp-shade.3mf')];
  expect(asked([...files, sliced('lamp-shade_0.2mm_PLA.bgcode')])).toEqual([
    'lamp-shade_0.2mm_PLA.bgcode from lamp-shade.3mf',
  ]);
  // It has no filament 3, so it can't be.
  expect(asked([...files, sliced('lamp_0.2mm.bgcode', 50, 3)])).toEqual([]);
});

it('has one sliced file for each bed', () => {
  const read = [model('box.3mf'), sliced('box_1.gcode'), sliced('box_2.gcode')];
  expect(asked(read)).toEqual(['box_1.gcode from box.3mf']);
  expect(plan(read, [], true).add.map(({ name, beds }) => [name, beds.length])).toEqual([
    ['box.3mf', 1],
    ['box_2.gcode', 1],
  ]);
  expect(plan(read, [], false).add.map(({ name, beds }) => [name, beds.length])).toEqual([
    ['box.3mf', 0],
    ['box_1.gcode', 1],
    ['box_2.gcode', 1],
  ]);
});

it('puts a sliced file in with a model that is in the project', () => {
  const read = [sliced('lamp_shade.bgcode')];
  expect(plan(read, [mockModel], true)).toEqual({
    add: [],
    models: [],
    change: [
      {
        id: 'file-lamp',
        beds: [
          mockModel.beds[0],
          { name: 'lamp_shade.bgcode', grams: [{ index: 1, grams: 50 }], printed: 0 },
        ],
      },
    ],
  });
  // Both of its beds are sliced.
  const full = { ...mockModel, beds: [mockModel.beds[0], { ...mockModel.beds[0], name: 'b' }] };
  expect(asked(read, [full])).toEqual([]);
});

it('puts a sliced file that is in the project in with a new model', () => {
  const read = [model('clips.3mf')];
  expect(asked(read, [mockSliced])).toEqual(['clips.gcode from clips.3mf']);
  expect(plan(read, [mockSliced], true).add).toMatchObject([
    { name: 'clips.3mf', replaces: ['file-clips'], beds: mockSliced.beds, copies: 3 },
  ]);
  expect(plan(read, [mockSliced], false).add).toMatchObject([{ replaces: [], beds: [] }]);
});

it('replaces a file by its new version, and keeps what still holds', () => {
  const [again] = plan([sliced('Clips.gcode', 25)], [mockSliced], true).add;
  expect(again).toMatchObject({
    replaces: ['file-clips'],
    copies: 3,
    beds: [{ grams: [{ index: 1, grams: 25 }], printed: 1 }],
  });
  // A model has to be sliced again.
  const [lamp] = plan([model('lamp.3mf')], [{ ...mockModel, copies: 2 }], true).add;
  expect(lamp).toMatchObject({ replaces: ['file-lamp'], copies: 2, beds: [], printed: 0 });

  expect(plan([sliced('clips.gcode')], [mockSliced], false).add).toMatchObject([
    { replaces: [], copies: 1, beds: [{ printed: 0 }] },
  ]);
});

it('keeps the colors that were set for a file that had starter ones', () => {
  const starter = { index: 1, colorHex: '#ff8000', isStarterColor: true, parts: [] };
  const read = [model('lamp.3mf', { filaments: [starter, { ...starter, index: 3 }] })];
  const [lamp] = plan(read, [mockModel], true).add;
  expect(lamp.filaments[0]).toMatchObject({ colorHex: '#000000', isStarterColor: undefined });
  // Nobody said anything about this one yet.
  expect(lamp.filaments[1]).toMatchObject({ colorHex: '#ff8000', isStarterColor: true });
  const [apart] = plan(read, [mockModel], false).add;
  expect(apart.filaments[0]).toMatchObject({ colorHex: '#ff8000', isStarterColor: true });
});

it('replaces the bed of a model that was sliced again', () => {
  const files = [{ ...mockModel, beds: [{ ...mockModel.beds[0], printed: 1 }] }];
  const read = [sliced('lamp_base.bgcode', 240)];
  expect(asked(read, files)).toEqual(['lamp_base.bgcode again']);
  expect(plan(read, files, true)).toEqual({
    add: [],
    models: [],
    change: [
      {
        id: 'file-lamp',
        beds: [{ name: 'lamp_base.bgcode', grams: [{ index: 1, grams: 240 }], printed: 1 }],
      },
    ],
  });
});

it('gives nothing to a file that is being replaced', () => {
  const read = [model('lamp.3mf'), sliced('lamp_shade.bgcode')];
  const { add, change } = plan(read, [mockModel], true);
  expect(change).toEqual([]);
  expect(add).toMatchObject([
    { name: 'lamp.3mf', replaces: ['file-lamp'], beds: [{ name: 'lamp_shade.bgcode' }] },
  ]);
});

it('sends no more than the API takes', () => {
  const [file] = plan(
    [
      model(`${'x'.repeat(300)}.3mf`, {
        bedCount: 40,
        filaments: Array.from({ length: 40 }, (_, index) => ({
          index,
          parts: Array.from({ length: 30 }, (_part, i) => (i === 0 ? ' ' : 'y'.repeat(300))),
        })),
      }),
    ],
    [],
    true,
  ).add;
  expect(file.name).toHaveLength(LIMITS.fileName);
  expect(file.bedCount).toBe(LIMITS.beds);
  expect(file.filaments).toHaveLength(LIMITS.fileFilaments);
  expect(file.filaments[0].parts).toHaveLength(LIMITS.filamentParts);
  expect(file.filaments[0].parts[0]).toHaveLength(LIMITS.name);
});

it('keeps how often each bed is printed, if the new version has as many', () => {
  const before = { ...mockModel, copies: 1, bedCopies: [3, 1] };
  const next = (bedCount: number) =>
    plan([model('lamp.3mf', { bedCount })], [before], true).add[0].bedCopies;
  expect(next(2)).toEqual([3, 1]);
  expect(next(3)).toBeUndefined();
});
