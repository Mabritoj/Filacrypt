import type { MaterialType } from './openPrintTag';

// These match the backend's project-service.

/** A filament a file needs. `index` is its place in the slicer; two with the same one are a color change. */
export interface FileFilament {
  index: number;
  colorHex?: string;
  materialType?: MaterialType;
  /** The slicer filled in its color, and nobody has said yet that it's the one they want. */
  isStarterColor?: boolean;
  /** The parts printed with it. */
  parts: string[];
  /** The beds it's used on, from 1. Left out when there is one bed, or when it isn't known. */
  onBeds?: number[];
}

/** One sliced file, which prints one bed. */
export interface Bed {
  name: string;
  /** Which bed of its model it is, from 1. Left out when there is one bed, or when it isn't known. */
  number?: number;
  /** What one print of it uses, as far as the file says. */
  grams: { index: number; grams: number }[];
  /** How many of the copies are printed. */
  printed: number;
}

export interface ProjectFile {
  id: string;
  projectId: string;
  name: string;
  /** A model to slice, or a file that was added sliced. */
  kind: 'model' | 'sliced';
  /** How many beds it takes to print, sliced or not. */
  bedCount: number;
  filaments: FileFilament[];
  beds: Bed[];
  /** How often it's printed. */
  copies: number;
  /** How often each of its beds is printed, in their order, when they have their own. `copies` is then for a bed without a known number. */
  bedCopies?: number[];
  /** How many copies are printed of what isn't in `beds`. */
  printed: number;
  /** A data URL. The list of projects leaves it out. */
  picture?: string;
  /** How large its stored model is, once there is one to show in 3D. */
  modelBytes?: number;
  addedAt: string;
  addedBy: string;
}

/** The spools chosen for one filament, in the order they were chosen. */
export interface SpoolsForFilament {
  colorHex?: string;
  materialType?: MaterialType;
  isStarterColor?: boolean;
  spoolIds: string[];
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  /** The first picture in its files. */
  picture?: string;
  choices: SpoolsForFilament[];
  files: ProjectFile[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}
