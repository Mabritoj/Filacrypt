import type { SpoolNfcTagStatus, Workspace } from '../../api/types';
import type { OpenPrintTagPayload } from '../../utils/openPrintTag/types';
import { LIMITS } from '../../utils/limits';
import { finishFirst } from '../spool-form/finish';
import { isPlausibleDate, type SpoolDraft } from '../spool-form/spoolForm';

/**
 * Chrome reports ISO 15693 serial numbers least-significant-byte first, so a
 * real ICODE tag arrives as "3c:d9:2f:66:08:01:04:e0" when its actual UID is
 * E0:04:01:08:66:2F:D9:3C. The E0 prefix (ISO/IEC 7816-6 manufacturer code)
 * only appears once reversed, and every other surface in the app displays
 * UIDs most-significant-byte first, so normalise here.
 *
 * 7-byte NFC-A (NTAG) UIDs are already reported most-significant first and are
 * left alone.
 */
export function normaliseSerialNumber(serialNumber: string): string {
  const bytes = serialNumber.split(':').filter((part) => part.length > 0);
  if (bytes.length === 0) return '';
  const ordered = bytes.length === 8 ? [...bytes].reverse() : bytes;
  return ordered.map((byte) => byte.toUpperCase().padStart(2, '0')).join(':');
}

/**
 * Web NFC exposes no tag-technology discriminator -- only a serial number --
 * so the standard has to be inferred from the UID shape. This is a heuristic,
 * not a fact reported by the platform: ISO 15693 UIDs are 8 bytes beginning
 * E0, NTAG UIDs are 7 bytes beginning 04.
 */
export function inferTagStandard(normalisedUid: string): string {
  const bytes = normalisedUid.split(':');
  if (bytes.length === 8 && bytes[0] === 'E0') return 'NFC-V (ISO 15693)';
  if (bytes.length === 7 && bytes[0] === '04') return 'NFC-A (NTAG)';
  return 'NFC';
}

/** `value`, unless the API would refuse it. */
const within = (value: number | undefined, least: number, most: number) =>
  value !== undefined && value >= least && value <= most ? value : undefined;
const aboveZero = (value: number | undefined, most: number) =>
  value === 0 ? undefined : within(value, 0, most);
const bedTemp = (value: number | undefined) => within(value, LIMITS.tempMinC, LIMITS.bedTempC);
const code = (value: string | undefined) =>
  value?.trim() && value.trim().length <= LIMITS.code ? value : undefined;

/**
 * What a tag says about its spool, to review before adding it. Most of it has
 * no field in the form but is kept all the same: `instanceUuid`, for one, is
 * what will later match a rescanned spool to its inventory record. What the
 * tag leaves out stays out, except the facts every spool needs. So does a
 * nonsense value the form has no field for: nobody could put it right.
 */
export function payloadToDraft(
  payload: OpenPrintTagPayload,
  workspace: Workspace | undefined,
): SpoolDraft {
  // Prefer the measured weight over the advertised one: a tag that reports
  // both is telling us the spool really weighs the actual figure.
  const netWeightG = payload.actualNetWeightG ?? payload.nominalNetWeightG ?? 1000;
  const { consumedWeightG } = payload.aux;

  return {
    brand: payload.brandName,
    materialName: payload.materialName,
    materialType: payload.materialType ?? 'PLA',
    tags: finishFirst(payload.tags),
    colorHex: payload.primaryColorHex,
    netWeightG,
    actualNetWeightG: aboveZero(payload.actualNetWeightG, LIMITS.weightG),
    // Left out for a full spool.
    ...(consumedWeightG !== undefined && {
      remainingWeightG: Math.max(0, netWeightG - consumedWeightG),
    }),
    emptyContainerWeightG: payload.emptyContainerWeightG ?? workspace?.defaultEmptySpoolWeightG,
    filamentDiameterMm: payload.filamentDiameterMm,
    densityGCm3: aboveZero(payload.densityGCm3, LIMITS.densityGCm3),
    totalLengthMm: within(payload.nominalFullLengthMm, 0, LIMITS.lengthMm),
    minNozzleTempC: payload.minNozzleTempC,
    maxNozzleTempC: payload.maxNozzleTempC,
    preheatTempC: within(payload.preheatTempC, LIMITS.tempMinC, LIMITS.nozzleTempC),
    minBedTempC: payload.minBedTempC,
    maxBedTempC: bedTemp(payload.maxBedTempC),
    minChamberTempC: bedTemp(payload.minChamberTempC),
    maxChamberTempC: bedTemp(payload.maxChamberTempC),
    idealChamberTempC: bedTemp(payload.idealChamberTempC),
    instanceUuid: code(payload.instanceUuid),
    packageUuid: code(payload.packageUuid),
    materialUuid: code(payload.materialUuid),
    brandUuid: code(payload.brandUuid),
    gtin: code(payload.gtin),
    serial: code(payload.brandSpecificInstanceId),
    manufacturedAt:
      payload.manufacturedAt && isPlausibleDate(payload.manufacturedAt)
        ? payload.manufacturedAt
        : undefined,
  };
}

export function payloadToTagStatus(
  payload: OpenPrintTagPayload,
  serialNumber: string,
  payloadByteLength: number,
  scannedAt: string,
): SpoolNfcTagStatus {
  const uid = normaliseSerialNumber(serialNumber);
  return {
    uid,
    standard: inferTagStandard(uid),
    writeProtection: payload.writeProtection ?? 'no',
    healthy: true,
    lastScannedAt: scannedAt,
    memoryUsedBytes: payloadByteLength,
    // Deliberately omitted: Web NFC cannot report a tag's total capacity, and
    // inventing a plausible number would be worse than showing nothing.
  };
}

/** A tag that has been read, ready to review. */
export interface ScannedTag {
  draft: SpoolDraft;
  status: SpoolNfcTagStatus;
}
