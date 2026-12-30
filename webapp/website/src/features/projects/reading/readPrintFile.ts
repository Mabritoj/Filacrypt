import { readBinaryGcode, readGcode } from './slicedFile';
import { read3mf } from './threeMf';
import { UnreadableFile, type ParsedFile } from './types';

const READERS: [ending: string, read: (file: File) => Promise<ParsedFile>][] = [
  ['.3mf', read3mf],
  ['.bgcode', readBinaryGcode],
  ['.bgc', readBinaryGcode],
  ['.gcode', readGcode],
  ['.gco', readGcode],
];

/**
 * For a file input's `accept`. The last one is for phones and tablets, which
 * may not know the endings and then let nobody pick a file.
 */
export const PRINT_FILES = [...READERS.map(([ending]) => ending), 'application/octet-stream'].join(
  ',',
);

/**
 * Reads which filaments a print file needs, here in the browser: the file
 * itself is never sent anywhere. Rejects with an `UnreadableFile` that says why
 * when it can't.
 */
export async function readPrintFile(file: File): Promise<ParsedFile> {
  const reader = READERS.find(([ending]) => file.name.toLowerCase().endsWith(ending));
  if (!reader) throw new UnreadableFile('Only 3MF and G-code files can be read.');
  try {
    return await reader[1](file);
  } catch (error) {
    if (error instanceof UnreadableFile) throw error;
    // Whatever goes wrong half-way through a file comes from what's in it.
    throw new UnreadableFile('This file is damaged.');
  }
}
