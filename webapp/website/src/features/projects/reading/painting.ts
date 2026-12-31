/**
 * The filaments a triangle is painted with, from PrusaSlicer's code for it. The
 * code is a tree, read from its last digit: a triangle that was split up, or
 * the filament of one that wasn't. 0 is the part's own.
 *
 * `TriangleSelector::deserialize` in PrusaSlicer has the same rules.
 */
export function paintedWith(code: string): Set<number> {
  const filaments = new Set<number>();
  let at = code.length;
  const next = () => parseInt(code[--at], 16);
  while (at > 0) {
    const digit = next();
    const isSplit = (digit & 0b11) !== 0;
    if (isSplit) continue;
    const filament = digit >> 2 === 0b11 ? next() + 3 : digit >> 2;
    if (filament > 0) filaments.add(filament);
  }
  return filaments;
}
