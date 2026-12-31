/**
 * The colors PrusaSlicer gives the tools of Prusa's printers, in order. A
 * printer with fewer tools has the first ones.
 */
const TOOL_COLORS = [
  // XL, and MMU2 and later.
  ['#ff8000', '#db5182', '#3ec0ff', '#ff4f4f', '#fbeb7d'],
  // The first MMU.
  ['#ffaa55', '#e37ba0', '#4ecdd3', '#fb7259'],
  // INDX.
  ['#f58231', '#1f77b4', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#17becf', '#bcbd22'],
];

/** The colors its common filament profiles come with, whatever color the spool is. */
const FILAMENT_COLORS = new Set([
  '#ff8000', // PLA and PETG
  '#fff2ec', // ABS and ASA
  '#008000', // Flexible
  '#dee0e6', // PC
  '#bbbbbb', // Carbon fiber
  '#ffff6f', // PVB
  '#ffffd7', // HIPS and other supports
  '#29b2b2', // A profile made from nothing
]);

/** Whether nobody touched the colors of the tools. With one changed, the others were seen too. */
export const areStarterTools = (colors: (string | undefined)[]): boolean =>
  TOOL_COLORS.some((starters) => colors.every((color, i) => color && color === starters[i]));

export const isStarterFilament = (color: string | undefined): boolean =>
  FILAMENT_COLORS.has(color ?? '');
