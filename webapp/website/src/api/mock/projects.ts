import type { Project, ProjectFile } from '../types';

const added = {
  projectId: 'project-lamp',
  addedAt: '2026-07-01T00:00:00.000Z',
  addedBy: 'user-1',
};

/** Two beds: a black one that is sliced, and an orange one that isn't yet. */
export const mockModel: ProjectFile = {
  ...added,
  id: 'file-lamp',
  name: 'lamp.3mf',
  kind: 'model',
  bedCount: 2,
  filaments: [
    { index: 1, colorHex: '#000000', materialType: 'PLA', parts: ['Base', 'Arm'] },
    { index: 2, colorHex: '#e8621d', materialType: 'PETG', parts: ['Shade'] },
  ],
  beds: [{ name: 'lamp_base.bgcode', grams: [{ index: 1, grams: 260 }], printed: 0 }],
  copies: 1,
  printed: 0,
};

/** Clips in the same black, sliced. */
export const mockSliced: ProjectFile = {
  ...added,
  id: 'file-clips',
  name: 'clips.gcode',
  kind: 'sliced',
  bedCount: 1,
  filaments: [{ index: 1, colorHex: '#000000', materialType: 'PLA', parts: [] }],
  beds: [{ name: 'clips.gcode', grams: [{ index: 1, grams: 20 }], printed: 1 }],
  copies: 3,
  printed: 0,
};

/** Needs 300 g of black PLA and some orange PETG. No spools are chosen. */
export const mockProject: Project = {
  id: 'project-lamp',
  workspaceId: 'workspace-1',
  name: 'Desk lamp',
  choices: [],
  files: [mockModel, mockSliced],
  createdAt: '2026-07-01T00:00:00.000Z',
  createdBy: 'user-1',
  updatedAt: '2026-07-01T00:00:00.000Z',
};
