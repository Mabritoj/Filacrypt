import { collect, decodeText, readBytes, unpack } from './bytes';
import { describeFilament, Settings } from './settings';
import { UnreadableFile, type ParsedFilament, type ParsedFile } from './types';

/** The summary and the settings are at the end of a G-code file, the pictures at the start. */
const EDGE_BYTES = 2 * 1024 * 1024;

const sliced = (name: string, settings: Settings, picture: Blob | undefined): ParsedFile => ({
  name,
  kind: 'sliced',
  bedCount: 1,
  filaments: usedFilaments(settings),
  picture,
});

function usedFilaments(settings: Settings): ParsedFilament[] {
  const [grams, lengths] = ['filament used [g]', 'filament used [mm]'].map((key) =>
    settings.list(key, ',').map(Number),
  );
  const filaments = Array.from({ length: Math.max(grams.length, lengths.length) }, (_, i) => ({
    index: i + 1,
    ...describeFilament(settings, i + 1),
    // Without a density the slicer has the length, and 0 g.
    grams: grams[i] > 0 ? grams[i] : undefined,
    parts: [],
  })).filter(({ grams, index }) => grams !== undefined || lengths[index - 1] > 0);
  if (filaments.length === 0) {
    throw new UnreadableFile("This file doesn't say which filament it uses.");
  }
  return filaments;
}

/** The largest one the browser can show. */
const largest = (pictures: Blob[]): Blob | undefined =>
  pictures.reduce<Blob | undefined>(
    (best, picture) => (picture.size > (best?.size ?? 0) ? picture : best),
    undefined,
  );

const PICTURE = /; thumbnail(_JPG)? begin [^\n]*\n([\s\S]*?); thumbnail\1 end/g;

/** A `.gcode` file: text, with what was used in its last lines. */
export async function readGcode(file: File): Promise<ParsedFile> {
  const [start, end] = await Promise.all(
    [file.slice(0, EDGE_BYTES), file.slice(-EDGE_BYTES)].map(async (part) =>
      decodeText(await readBytes(part)),
    ),
  );
  const pictures = [...start.matchAll(PICTURE)].flatMap(([, jpg, lines]) => {
    try {
      const bytes = Uint8Array.from(atob(lines.replace(/[;\s]/g, '')), (char) =>
        char.charCodeAt(0),
      );
      return [new Blob([bytes], { type: jpg ? 'image/jpeg' : 'image/png' })];
    } catch {
      return [];
    }
  });
  return sliced(file.name, new Settings(end), largest(pictures));
}

// The format: https://github.com/prusa3d/libbgcode/blob/main/doc/specifications.md
const MAGIC = 'GCDE';
const HEADER_BYTES = 10;
const BLOCK = { gcode: 1, thumbnail: 5 };
const PLAIN = 0;
const DEFLATE = 1;
const CHECKSUM_BYTES = 4;
/** Its size when packed, which a plain block leaves out. */
const LONG_BLOCK_HEADER = 12;
const SHORT_BLOCK_HEADER = 8;
const PICTURE_TYPES = ['image/png', 'image/jpeg'];

/** A `.bgcode` file: blocks, with everything that's needed before the G-code itself. */
export async function readBinaryGcode(file: File): Promise<ParsedFile> {
  const header = new DataView((await readBytes(file.slice(0, HEADER_BYTES))).buffer);
  if (header.byteLength < HEADER_BYTES || (await file.slice(0, 4).text()) !== MAGIC) {
    throw new UnreadableFile('This file is damaged, or not a binary G-code file.');
  }
  const checksum = header.getUint16(8, true) === 0 ? 0 : CHECKSUM_BYTES;

  const texts: string[] = [];
  const pictures: Blob[] = [];
  let at = HEADER_BYTES;
  while (at + LONG_BLOCK_HEADER <= file.size) {
    const block = new DataView(
      (await readBytes(file.slice(at, at + LONG_BLOCK_HEADER + 2))).buffer,
    );
    const type = block.getUint16(0, true);
    if (type === BLOCK.gcode) break;
    const packing = block.getUint16(2, true);
    const headerBytes = packing === PLAIN ? SHORT_BLOCK_HEADER : LONG_BLOCK_HEADER;
    const bytes = block.getUint32(packing === PLAIN ? 4 : 8, true);
    const format = block.getUint16(headerBytes, true);
    const from = at + headerBytes + (type === BLOCK.thumbnail ? 6 : 2);
    const content = file.slice(from, from + bytes);

    if (type === BLOCK.thumbnail) {
      const pictureType = PICTURE_TYPES[format];
      if (pictureType) pictures.push(content.slice(0, content.size, pictureType));
    } else if (packing === PLAIN) {
      texts.push(await content.text());
    } else if (packing === DEFLATE) {
      texts.push(decodeText(await collect(unpack(content, 'deflate'))));
    }
    at = from + bytes + checksum;
  }
  return sliced(file.name, new Settings(texts.join('\n')), largest(pictures));
}
