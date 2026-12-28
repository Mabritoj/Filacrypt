/** Working out how much filament a length is, and whether two names mean the same material. */

/**
 * Usual densities in g/cm³, for spools without their own. Fillers and blends
 * move them by a few percent either way.
 */
const DENSITIES: Record<string, number> = {
  PLA: 1.24,
  PETG: 1.27,
  PET: 1.38,
  PCTG: 1.23,
  CPE: 1.25,
  ABS: 1.04,
  ASA: 1.07,
  HIPS: 1.04,
  PS: 1.04,
  PC: 1.2,
  TPU: 1.21,
  TPE: 1.2,
  TPC: 1.2,
  PEBA: 1.02,
  PA6: 1.14,
  PA66: 1.14,
  PA612: 1.06,
  PA11: 1.03,
  PA12: 1.01,
  PP: 0.9,
  PVA: 1.23,
  PVB: 1.08,
  BVOH: 1.14,
  PHA: 1.25,
  PMMA: 1.18,
  POM: 1.41,
  PBT: 1.31,
  PEI: 1.27,
  PEEK: 1.3,
  PEKK: 1.28,
  PPS: 1.35,
  PPSU: 1.29,
  PVDF: 1.78,
};
const DEFAULT_DENSITY = 1.24;
const DEFAULT_DIAMETER_MM = 1.75;

/** Keeps float noise (868.3 - 700.1) out of stored weights. */
export const roundGrams = (grams: number) => Math.round(grams * 100) / 100;

const materialName = (material: string) => material.trim().toUpperCase();

export interface Filament {
  filamentDiameterMm?: number;
  densityGCm3?: number;
  materialType?: string;
}

/** What a length of filament weighs, going by the spool's own numbers where it has them. */
export function lengthToGrams(lengthMm: number, { filamentDiameterMm, densityGCm3, materialType = '' }: Filament): number {
  const radiusCm = (filamentDiameterMm || DEFAULT_DIAMETER_MM) / 20;
  const density = densityGCm3 || DENSITIES[materialName(materialType)] || DEFAULT_DENSITY;
  return (lengthMm / 10) * Math.PI * radiusCm ** 2 * density;
}

/**
 * Whether a printer named a different material than the spool's. Only when it
 * used a name we know: "PLA Silk" or "Generic" says too little to warn about.
 */
export function isOtherMaterial(reported: string | undefined, spoolMaterial: string): boolean {
  if (reported === undefined) return false;
  const name = materialName(reported);
  return name in DENSITIES && name !== materialName(spoolMaterial);
}
