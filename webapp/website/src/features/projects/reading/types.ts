import type { MaterialType } from '../../../api/types';

/** One filament a file asks for. Whatever the file doesn't say is left out, never guessed. */
export interface ParsedFilament {
  /** Its place in the slicer, from 1. A color change partway through a print gives two with the same one. */
  index: number;
  /** As `#rrggbb`. */
  colorHex?: string;
  materialType?: MaterialType;
  /** The color is one the slicer filled in, so it may not be what the person wants. */
  isStarterColor?: boolean;
  /** Purge included. */
  grams?: number;
  /** The beds it's used on, from 1. Only for a project with several, and when that's known for all of it. */
  onBeds?: number[];
  /** The names of the parts printed with it. A sliced file doesn't have them. */
  parts: string[];
}

/** What a print file says, whichever slicer and format it came from. */
export interface ParsedFile {
  name: string;
  /** A project to slice, or a file that was sliced and is ready to print. */
  kind: 'model' | 'sliced';
  /** How many beds the project fills. Each is sliced into a file of its own. */
  bedCount: number;
  /** Only the ones that are used. */
  filaments: ParsedFilament[];
  /** The preview picture, when the file has one. */
  picture?: Blob;
}

/** A file that can't be used. The message says why, for the person who added it. */
export class UnreadableFile extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreadableFile';
  }
}
