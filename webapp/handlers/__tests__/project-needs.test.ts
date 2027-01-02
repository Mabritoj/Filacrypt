/**
 * What a project needs is worked out twice: on the website, for its pages, and
 * by project-service, for the assistant. Both have to say the same.
 */
import path from 'path';
import { printProgress, projectNeeds, type ProjectFile, type ProjectWithFiles } from 'project-service';
import { WEBAPP } from './sources.js';

interface WebsiteNeed {
  colorHex?: string;
  materialType?: string;
  isStarterColor?: boolean;
  parts: string[];
  prints: { grams: number }[];
  grams: number;
  uncounted: string[];
  spoolIds: string[];
}
// Not imported: the website is a TypeScript project of its own, with other settings.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const website = require(path.join(WEBAPP, 'website', 'src', 'features', 'projects', 'needs.ts')) as {
  filamentNeeds(project: ProjectWithFiles): WebsiteNeed[];
  printUnits(file: ProjectFile): { name: string; copies: number; printed: number }[];
};

const base: ProjectFile = {
  id: 'f', projectId: 'p', name: 'lamp.3mf', kind: 'model', bedCount: 1, copies: 1, printed: 0, addedAt: '', addedBy: '',
  filaments: [
    { index: 1, colorHex: '#000000', materialType: 'PLA', parts: ['Base', 'Arm'] },
    { index: 2, colorHex: '#e8621d', materialType: 'PETG', parts: [] },
  ],
  beds: [],
};
const bed = (name: string, grams: [index: number, grams: number][], more: object = {}) => ({
  name, grams: grams.map(([index, amount]) => ({ index, grams: amount })), printed: 0, ...more,
});
const onBeds = (...beds: number[][]) => base.filaments.map((filament, i) => ({ ...filament, onBeds: beds[i] }));

const files: Record<string, Partial<ProjectFile>[]> = {
  'a model that is not sliced': [{}],
  'several copies, some printed': [{ copies: 4, beds: [bed('a.gcode', [[1, 20.5], [2, 3]], { printed: 1 })] }],
  'everything printed': [{ copies: 2, beds: [bed('a.gcode', [[1, 20], [2, 3]], { printed: 2 })] }],
  'a filament that no bed uses': [{ beds: [bed('a.gcode', [[1, 20]])] }],
  'a sliced file without grams': [{ beds: [bed('a.gcode', [])] }],
  'two beds, one sliced and known by its name': [{ bedCount: 2, filaments: onBeds([1], [2]), beds: [bed('lamp_bed2.gcode', [[2, 30]])] }],
  'two beds, one known by its filaments': [{ bedCount: 2, filaments: onBeds([1], [2]), beds: [bed('x.gcode', [[1, 30]])] }],
  'two beds that look alike': [{ bedCount: 2, filaments: onBeds([1, 2], [1, 2]), beds: [bed('x.gcode', [[1, 30], [2, 1]])] }],
  'copies for each bed': [{ bedCount: 3, filaments: onBeds([1, 3], [2]), bedCopies: [5, 2, 1], printed: 1, beds: [bed('x.gcode', [[2, 7]], { number: 2, printed: 1 })] }],
  'copies for each bed, none known': [{ bedCount: 3, bedCopies: [5, 2, 1], beds: [bed('x.gcode', [[1, 7]])] }],
  'a color change': [{ filaments: base.filaments.map((filament) => ({ ...filament, index: 1 })), beds: [bed('a.gcode', [[1, 20]])] }],
  'the same filament in two files, and a starter color': [
    { beds: [bed('a.gcode', [[1, 20], [2, 3]])] },
    { name: 'clips.3mf', beds: [bed('b.gcode', [[1, 5]])] },
    { name: 'blank.3mf', filaments: [{ ...base.filaments[0], isStarterColor: true }, { index: 2, parts: [] }] },
  ],
};

it.each(Object.entries(files))('the website and the backend need the same for %s', (_name, changes) => {
  const project = {
    id: 'p', workspaceId: 'ws-1', name: 'Lamp', createdAt: '', createdBy: '', updatedAt: '',
    choices: [{ colorHex: '#000000', materialType: 'PLA', spoolIds: ['a', 'b'] }],
    files: changes.map((change) => ({ ...base, ...change })),
  } as ProjectWithFiles;

  const expected = website.filamentNeeds(project).map(({ colorHex, materialType, isStarterColor, parts, prints, grams, uncounted, spoolIds }) => ({
    colorHex, materialType, isStarterColor, parts, prints: prints.length, grams: expect.closeTo(grams, 6), uncounted, spoolIds,
  }));
  expect(expected.length).toBeGreaterThan(0);
  expect(projectNeeds(project)).toEqual(expected);
  expect(printProgress(project)).toEqual(
    project.files.flatMap(website.printUnits).map(({ name, copies, printed }) => ({ name, copies, printed })),
  );
});
