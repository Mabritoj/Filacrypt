/** 1.75 mm PLA at 1.24 g/cm³ weighs about 2.98 g per meter. */
const PLA_GRAMS_PER_METER = 2.98;

export function plaLengthMm(grams: number): number {
  return (grams / PLA_GRAMS_PER_METER) * 1000;
}
