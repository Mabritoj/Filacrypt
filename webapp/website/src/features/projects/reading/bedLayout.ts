import type { Settings } from './settings';

/** Where something stands, in mm. */
export interface Position {
  x: number;
  y: number;
}

/**
 * Which bed a position is on, from 1. PrusaSlicer lays the beds of a project out
 * in a square that grows, and puts a part at its place on the whole of that:
 *
 *     7 8 9
 *     3 4 6
 *     1 2 5
 *
 * Gives nothing for a position before the first bed, or without a bed in the settings.
 */
export function bedFinder(settings: Settings): (position: Position) => number | undefined {
  const corners = settings.list('bed_shape', ',').map((corner) => corner.split('x').map(Number));
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  const left = Math.min(...xs);
  const front = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const depth = Math.max(...ys) - front;
  if (!(width > 0 && depth > 0)) return () => undefined;
  // The same as `MultipleBeds::bed_gap` in PrusaSlicer, which can't change without breaking its files.
  const gap = Math.min(100, Math.hypot(width, depth) * 0.3);

  return ({ x, y }) => {
    const column = Math.floor((x - left + gap / 2) / (width + gap));
    const row = Math.floor((y - front + gap / 2) / (depth + gap));
    if (!(column >= 0 && row >= 0)) return undefined;
    const ring = Math.max(column, row);
    return 1 + ring * ring + (column > row ? row : ring + column);
  };
}
