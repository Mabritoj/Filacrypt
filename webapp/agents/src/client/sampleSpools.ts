/** A small made-up inventory, in the shape Filacrypt's `GET /spools` returns. */
import type { Spool } from 'spool-service';

const base = {
  workspaceId: 'sample',
  tags: [],
  netWeightG: 1_000,
  filamentDiameterMm: 1.75,
  addedBy: 'sample',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const petg = { materialType: 'PETG', minNozzleTempC: 230, maxNozzleTempC: 250, minBedTempC: 80, maxBedTempC: 90, dryingTempC: 65, dryingTimeMin: 360 };
const pla = { materialType: 'PLA', minNozzleTempC: 200, maxNozzleTempC: 220, minBedTempC: 55, maxBedTempC: 65 };

export const sampleSpools: Spool[] = [
  { ...base, ...petg, id: 'petg-black-full', brand: 'Prusament', materialName: 'PETG Jet Black', colorHex: '#101010', remainingWeightG: 780, status: 'stored', storageLocation: 'Shelf 2' },
  { ...base, ...petg, id: 'petg-black-low', brand: 'Prusament', materialName: 'PETG Jet Black', colorHex: '#101010', remainingWeightG: 120, status: 'in_use', loadedInPrinterId: 'printer-1', loadedInSlot: 1 },
  { ...base, ...petg, id: 'petg-orange', brand: 'Prusament', materialName: 'PETG Orange', colorHex: '#ff7a00', remainingWeightG: 640, status: 'stored' },
  { ...base, ...pla, id: 'pla-white', brand: 'Sample Filaments', materialName: 'PLA White', colorHex: '#ffffff', remainingWeightG: 410, status: 'in_use', loadedInPrinterId: 'printer-1', loadedInSlot: 2 },
  { ...base, ...pla, id: 'pla-gray-empty', brand: 'Sample Filaments', materialName: 'PLA Gray', colorHex: '#808080', remainingWeightG: 0, status: 'empty' },
];
