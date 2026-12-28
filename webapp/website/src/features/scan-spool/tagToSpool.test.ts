import { describe, expect, it } from 'vitest';
import { decodeOpenPrintTag } from '../../utils/openPrintTag/decode';
import {
  REAL_PRUSAMENT_PC_CF_PAYLOAD_HEX,
  REAL_PRUSAMENT_SERIAL_NUMBER,
  hexToBytes,
} from '../../utils/openPrintTag/fixtures';
import type { OpenPrintTagPayload } from '../../utils/openPrintTag/types';
import type { Workspace } from '../../api/types';
import {
  inferTagStandard,
  normaliseSerialNumber,
  payloadToDraft,
  payloadToTagStatus,
} from './tagToSpool';

function realPayload(): OpenPrintTagPayload {
  const result = decodeOpenPrintTag(hexToBytes(REAL_PRUSAMENT_PC_CF_PAYLOAD_HEX));
  if (!result.ok) throw new Error(`fixture failed to decode: ${result.message}`);
  return result.payload;
}

const emptyPayload: OpenPrintTagPayload = {
  tags: [],
  filamentDiameterMm: 1.75,
  aux: {},
  unknownMainKeys: [],
  unknownTagOrdinals: [],
};

const workspace: Workspace = {
  id: 'ws-1',
  name: 'My Workspace',
  ownerId: 'user-1',
  lowStockThresholdG: 200,
  defaultDiameterMm: 1.75,
  defaultEmptySpoolWeightG: 215,
  createdAt: '2025-01-01T00:00:00.000Z',
  callerRole: 'owner',
};

describe('normaliseSerialNumber', () => {
  it('reverses 8-byte ISO 15693 serials, which Chrome reports LSB-first', () => {
    // Chrome gave us this for a real ICODE tag; the E0 manufacturer prefix
    // only appears once the bytes are reversed.
    expect(normaliseSerialNumber(REAL_PRUSAMENT_SERIAL_NUMBER)).toBe('E0:04:01:08:66:2F:D9:3C');
  });

  it('leaves 7-byte NTAG serials in the order reported', () => {
    expect(normaliseSerialNumber('04:a2:b3:c4:d5:e6:f7')).toBe('04:A2:B3:C4:D5:E6:F7');
  });

  it('handles an empty serial without throwing', () => {
    expect(normaliseSerialNumber('')).toBe('');
  });
});

describe('inferTagStandard', () => {
  it('recognises ISO 15693 from an 8-byte E0-prefixed uid', () => {
    expect(inferTagStandard('E0:04:01:08:66:2F:D9:3C')).toBe('NFC-V (ISO 15693)');
  });

  it('recognises NTAG from a 7-byte 04-prefixed uid', () => {
    expect(inferTagStandard('04:A2:B3:C4:D5:E6:F7')).toBe('NFC-A (NTAG)');
  });

  it('falls back to a generic label rather than guessing', () => {
    expect(inferTagStandard('AA:BB:CC')).toBe('NFC');
  });
});

describe('payloadToDraft', () => {
  it('maps a real Prusament tag, including what the form has no field for', () => {
    expect(payloadToDraft(realPayload(), workspace)).toMatchObject({
      brand: 'Prusament',
      materialName: 'PC Blend Carbon Fiber Black',
      materialType: 'PC',
      colorHex: '#262727',
      emptyContainerWeightG: 277,
      minNozzleTempC: 275,
      maxNozzleTempC: 295,
      minBedTempC: 100,
      filamentDiameterMm: 1.75,
      // The tag advertises 800 g but measured 868 g.
      netWeightG: 868,
      actualNetWeightG: 868,
      densityGCm3: 1.22,
      serial: 'bf26593917',
    });
  });

  it('falls back to nominal weight when no actual weight is present', () => {
    const draft = payloadToDraft({ ...emptyPayload, nominalNetWeightG: 750 }, workspace);
    expect(draft.netWeightG).toBe(750);
  });

  it("makes nothing up for what the tag omits, beyond the workspace's own defaults", () => {
    const draft = payloadToDraft(emptyPayload, workspace);
    expect(Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined))).toEqual({
      materialType: 'PLA',
      tags: [],
      netWeightG: 1000,
      filamentDiameterMm: 1.75,
      emptyContainerWeightG: 215,
    });
  });

  it('leaves out what the API would refuse and the form has no field for', () => {
    const nonsense = {
      actualNetWeightG: 0,
      densityGCm3: 1240,
      nominalFullLengthMm: 4e9,
      preheatTempC: 900,
      maxBedTempC: 300,
      idealChamberTempC: -60,
      gtin: 'x'.repeat(65),
      brandUuid: ' ',
      manufacturedAt: '1970-01-01T00:00:00.000Z',
    };
    const draft = payloadToDraft({ ...emptyPayload, ...nonsense }, workspace);
    for (const field of Object.keys(nonsense)) {
      expect([field, draft[field as keyof typeof draft]]).toEqual([field, undefined]);
    }
    expect(draft.totalLengthMm).toBeUndefined();
  });

  it('says what is left only when the tag reports some was used', () => {
    const used = (consumedWeightG: number) =>
      payloadToDraft({ ...emptyPayload, aux: { consumedWeightG } }, workspace).remainingWeightG;
    expect(payloadToDraft(emptyPayload, workspace).remainingWeightG).toBeUndefined();
    expect(used(120)).toBe(880);
    expect(used(1200)).toBe(0);
  });
});

describe('payloadToTagStatus', () => {
  const scannedAt = '2026-07-26T10:00:00.000Z';

  it('builds tag status from a real scan', () => {
    const status = payloadToTagStatus(realPayload(), REAL_PRUSAMENT_SERIAL_NUMBER, 245, scannedAt);
    expect(status.uid).toBe('E0:04:01:08:66:2F:D9:3C');
    expect(status.standard).toBe('NFC-V (ISO 15693)');
    expect(status.healthy).toBe(true);
    expect(status.lastScannedAt).toBe(scannedAt);
    expect(status.memoryUsedBytes).toBe(245);
  });

  it('leaves total capacity undefined because Web NFC cannot report it', () => {
    const status = payloadToTagStatus(realPayload(), REAL_PRUSAMENT_SERIAL_NUMBER, 245, scannedAt);
    expect(status.memoryTotalBytes).toBeUndefined();
  });

  it('defaults write protection to "no" when the tag omits it', () => {
    expect(
      payloadToTagStatus(emptyPayload, '04:a2:b3:c4:d5:e6:f7', 10, scannedAt).writeProtection,
    ).toBe('no');
  });
});
