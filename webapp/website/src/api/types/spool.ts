import type {
  MaterialCertification,
  MaterialTag,
  MaterialType,
  NfcWriteProtection,
} from './openPrintTag';
import type { PrintFlag, PrintOutcome, PrintPlace } from './print';

export type SpoolStatus = 'in_use' | 'stored' | 'empty' | 'archived';

export interface SpoolNfcTagStatus {
  uid: string;
  standard: string;
  writeProtection: NfcWriteProtection;
  healthy: boolean;
  lastScannedAt?: string;
  lastWrittenAt?: string;
  memoryUsedBytes?: number;
  memoryTotalBytes?: number;
}

export interface Spool {
  id: string;
  workspaceId: string;

  brand: string;
  materialType: MaterialType;
  materialName: string;
  tags: MaterialTag[];
  certifications?: MaterialCertification[];
  colorHex?: string;

  netWeightG: number;
  actualNetWeightG?: number;
  emptyContainerWeightG?: number;
  remainingWeightG: number;

  filamentDiameterMm: number;
  densityGCm3?: number;
  totalLengthMm?: number;

  minNozzleTempC?: number;
  maxNozzleTempC?: number;
  preheatTempC?: number;
  minBedTempC?: number;
  maxBedTempC?: number;
  minChamberTempC?: number;
  maxChamberTempC?: number;
  idealChamberTempC?: number;
  maxVolumetricFlowMm3s?: number;
  partCoolingFanPct?: number;

  dryingTempC?: number;
  dryingTimeMin?: number;

  purchasePriceCents?: number;
  purchaseCurrency?: string;
  purchasedAt?: string;
  vendor?: string;

  storageLocation?: string;
  status: SpoolStatus;
  /** Where it is loaded. Only loading and unloading a slot change these. */
  loadedInPrinterId?: string;
  loadedInSlot?: number;
  openedAt?: string;

  brandUuid?: string;
  materialUuid?: string;
  packageUuid?: string;
  instanceUuid?: string;
  gtin?: string;
  batchLot?: string;
  serial?: string;
  manufacturedAt?: string;
  countryOfOrigin?: string;

  tag?: SpoolNfcTagStatus;

  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface UsageEvent extends Partial<PrintPlace> {
  id: string;
  spoolId: string;
  workspaceId: string;
  /** What was left after this event. Absent only on events from before it was recorded. */
  remainingWeightG?: number;
  /**
   * How much went since the event before: negative when some was added back,
   * absent on the first event, when the spool was added.
   */
  usedWeightG?: number;
  /** The print it came from, with what follows. Absent when the weight was set by hand. */
  printId?: string;
  printJobName?: string;
  outcome?: PrintOutcome;
  durationMin?: number;
  printerId?: string;
  flags?: PrintFlag[];
  /** The connection that reported the print. Absent for one logged by hand. */
  connectionName?: string;
  /** What the printer said the material was, when it isn't the spool's. */
  reportedMaterial?: string;
  loggedBy: string;
  occurredAt: string;
}
