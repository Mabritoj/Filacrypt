/** Radii of the hub and of a full spool, in SpoolGraphic's own units. */
export const HUB_RADIUS = 60;
export const FULL_RADIUS = 180;

/**
 * Outer radius of the winding for a fraction (0 to 1) of filament left. Weight
 * follows the wound *area*, not the radius, so the last grams shrink fastest.
 */
export function windingRadius(fraction: number): number {
  const clamped = Math.min(Math.max(fraction, 0), 1);
  return Math.sqrt(HUB_RADIUS ** 2 + clamped * (FULL_RADIUS ** 2 - HUB_RADIUS ** 2));
}

const SCALE_STEPS_G = [50, 100, 250, 500, 1000, 2500];
const MAX_MARKS = 4;

export interface ScaleMark {
  grams: number;
  label: string;
}

/** Round-number marks for the gram scale: at most four, so labels never touch. */
export function scaleMarks(netWeightG: number): ScaleMark[] {
  const step = SCALE_STEPS_G.find((candidate) => netWeightG / candidate <= MAX_MARKS);
  if (!step) return [];
  return Array.from({ length: Math.floor(netWeightG / step) }, (_, index) => {
    const grams = step * (index + 1);
    return { grams, label: grams >= 1000 ? `${grams / 1000}k` : `${grams}` };
  });
}
