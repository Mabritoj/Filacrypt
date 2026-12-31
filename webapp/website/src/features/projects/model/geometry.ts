import type { Placed } from './readShapes';

/** Nine numbers that turn and size, three for each axis, then three that move. */
export type Matrix = number[];
export type Point = [x: number, y: number, z: number];

export interface Bounds {
  min: Point;
  max: Point;
}

export const IDENTITY: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

/** `inner` first, then `outer`. */
export function multiply(outer: Matrix, inner: Matrix): Matrix {
  return Array.from({ length: 12 }, (_, i) => {
    const [row, axis] = [Math.floor(i / 3) * 3, i % 3];
    const moved = row === 9 ? outer[9 + axis] : 0;
    return (
      inner[row] * outer[axis] +
      inner[row + 1] * outer[3 + axis] +
      inner[row + 2] * outer[6 + axis] +
      moved
    );
  });
}

/** The box around shapes, by their own corners. */
export function boundsOf(placed: Placed[]): Bounds {
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (const { mesh, matrix: m } of placed) {
    const { positions: p } = mesh;
    for (let i = 0; i < p.length; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        const at = p[i] * m[axis] + p[i + 1] * m[3 + axis] + p[i + 2] * m[6 + axis] + m[9 + axis];
        if (at < min[axis]) min[axis] = at;
        if (at > max[axis]) max[axis] = at;
      }
    }
  }
  return { min, max };
}

/** The most room to leave between shapes, in mm. */
const GAP_MM = 20;

/**
 * Moves shapes closer when there's a lot of empty room between them: several
 * beds are far apart, and the shapes would be too small to see.
 */
export function closeGaps(placed: Placed[]): Placed[] {
  const boxes = placed.map((one) => boundsOf([one]));
  const matrices = placed.map(({ matrix }) => [...matrix]);
  for (const axis of [0, 1]) {
    let end = -Infinity;
    let shift = 0;
    const inOrder = boxes.map((box, i) => ({ i, from: box.min[axis], to: box.max[axis] }));
    for (const { i, from, to } of inOrder.sort((a, b) => a.from - b.from)) {
      if (Number.isFinite(end)) shift += Math.max(0, from - end - GAP_MM);
      matrices[i][9 + axis] -= shift;
      end = Math.max(end, to);
    }
  }
  return placed.map(({ mesh }, i) => ({ mesh, matrix: matrices[i] }));
}
