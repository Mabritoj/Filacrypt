/**
 * How long, how many and how much a request may say. The API refuses anything
 * past these and has the same list, word for word
 * (layers/common/src/shared/input-validation/limits.ts); a test compares them.
 */
export const LIMITS = {
  // Characters. `name` is for people, printers, connections, brands, vendors and storage locations.
  name: 80,
  materialName: 120,
  /** A batch, a serial number, a material ID and the like. */
  code: 64,
  usernameMin: 3,
  username: 30,
  email: 254,
  // How many.
  tags: 32,
  certifications: 16,
  slots: 16,
  // How much.
  weightG: 25_000,
  emptySpoolG: 5_000,
  diameterMm: 5,
  lengthMm: 15_000_000,
  densityGCm3: 20,
  tempMinC: -50,
  nozzleTempC: 500,
  bedTempC: 250,
  dryingTimeMin: 10_080,
  flowMm3s: 200,
  fanPct: 100,
  priceCents: 10_000_000,
};
