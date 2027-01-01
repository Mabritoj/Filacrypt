/** More than any printer has, and few enough for a byte. */
const MAX_FILAMENT = 250;

/**
 * A filament from its digits. One that doesn't fit in the first has another 3
 * lower, and in Bambu Studio more of them: 15 for each `F`.
 */
function readFilament(digit: number, next: () => number): number {
  if (digit >> 2 !== 0b11) return digit >> 2;
  let filament = 3;
  let more = next();
  for (; more === 15; more = next()) filament += 15;
  return Math.min(filament + more, MAX_FILAMENT);
}

/**
 * The filaments a triangle is painted with, from the slicer's code for it. The
 * code is a tree, read from its last digit: a triangle that was split up, or
 * the filament of one that wasn't. 0 is the part's own.
 *
 * `TriangleSelector::deserialize` in PrusaSlicer has the same rules, and in
 * Bambu Studio and OrcaSlicer.
 */
export function paintedWith(code: string): Set<number> {
  const filaments = new Set<number>();
  let at = code.length;
  const next = () => (at > 0 ? parseInt(code[--at], 16) : 0);
  while (at > 0) {
    const digit = next();
    const isSplit = (digit & 0b11) !== 0;
    if (isSplit) continue;
    const filament = readFilament(digit, next);
    if (filament > 0) filaments.add(filament);
  }
  return filaments;
}

/** A filament, or a triangle that is split. Its parts are from the last one to the first. */
type Painting = number | { side: number; parts: Painting[] };

function readPainting(code: string): Painting {
  let at = code.length;
  const next = () => (at > 0 ? parseInt(code[--at], 16) : 0);
  const read = (): Painting => {
    const digit = next();
    const splits = digit & 0b11;
    if (splits === 0) return readFilament(digit, next);
    return { side: (digit >> 2) % 3, parts: Array.from({ length: splits + 1 }, read) };
  };
  return read();
}

type Triangle = [a: number, b: number, c: number];

/**
 * Cuts a painted triangle up into pieces of one filament each. Corners are
 * numbers; `between` gives the one halfway two others.
 *
 * `TriangleSelector::perform_split` in PrusaSlicer has the same rules.
 */
export function cutPainted(
  code: string,
  whole: Triangle,
  between: (a: number, b: number) => number,
  add: (piece: Triangle, filament: number) => void,
) {
  function cut(painting: Painting, corners: Triangle) {
    if (typeof painting === 'number') {
      add(corners, painting);
      return;
    }
    const { side, parts } = painting;
    const [a, b, c] = [0, 1, 2].map((i) => corners[(side + i) % 3]);
    let pieces: Triangle[];
    if (parts.length === 2) {
      const bc = between(b, c);
      pieces = [
        [a, b, bc],
        [bc, c, a],
      ];
    } else if (parts.length === 3) {
      const [ab, ca] = [between(a, b), between(c, a)];
      pieces = [
        [a, ab, ca],
        [ab, b, ca],
        [b, c, ca],
      ];
    } else {
      const [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)];
      pieces = [
        [a, ab, ca],
        [ab, b, bc],
        [bc, c, ca],
        [ab, bc, ca],
      ];
    }
    pieces.reverse().forEach((piece, i) => cut(parts[i], piece));
  }
  cut(readPainting(code), whole);
}
