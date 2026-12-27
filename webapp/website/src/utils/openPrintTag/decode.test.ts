import { encode } from 'cbor2';
import { describe, expect, it } from 'vitest';
import { decodeOpenPrintTag } from './decode';
import {
  MINIMAL_NO_AUX_PAYLOAD_HEX,
  REAL_PRUSAMENT_PC_CF_PAYLOAD_HEX,
  UNKNOWN_KEYS_PAYLOAD_HEX,
  VECTOR_01_PAYLOAD_HEX,
  hexToBytes,
} from './fixtures';

function decodeHex(hex: string) {
  return decodeOpenPrintTag(hexToBytes(hex));
}

describe('decodeOpenPrintTag', () => {
  describe('a real Prusament PC Blend Carbon Fiber tag', () => {
    const result = decodeHex(REAL_PRUSAMENT_PC_CF_PAYLOAD_HEX);

    it('decodes successfully', () => {
      expect(result.ok).toBe(true);
    });

    it('reads the material identity', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.materialType).toBe('PC');
      expect(result.payload.materialName).toBe('PC Blend Carbon Fiber Black');
      expect(result.payload.brandName).toBe('Prusament');
      expect(result.payload.primaryColorHex).toBe('#262727');
    });

    it('maps tag ordinals through the lookup table, not array position', () => {
      if (!result.ok) throw new Error(result.message);
      // On-tag ordinals were [31, 12, 4, 30]. Indexing the display array would
      // have produced entirely different (and plausible-looking) tags.
      expect(result.payload.tags).toEqual([
        'contains_carbon_fiber',
        'blend',
        'abrasive',
        'contains_carbon',
      ]);
    });

    it('reads weights and lengths', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.nominalNetWeightG).toBe(800);
      expect(result.payload.actualNetWeightG).toBe(868);
      expect(result.payload.emptyContainerWeightG).toBe(277);
      expect(result.payload.nominalFullLengthMm).toBe(271554);
    });

    it('reads print temperatures', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.minNozzleTempC).toBe(275);
      expect(result.payload.maxNozzleTempC).toBe(295);
      expect(result.payload.minBedTempC).toBe(100);
      expect(result.payload.maxBedTempC).toBe(120);
    });

    it('rounds the half-float density instead of exposing IEEE artefacts', () => {
      if (!result.ok) throw new Error(result.message);
      // Stored as half-float 0xf93ce1, which inflates to 1.2197265625.
      expect(result.payload.densityGCm3).toBe(1.22);
    });

    it('defaults filament diameter to 1.75 when the tag omits it', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.filamentDiameterMm).toBe(1.75);
    });

    it('handles a present-but-empty aux region', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.aux.consumedWeightG).toBeUndefined();
    });

    it('recognises every field key on the tag', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.unknownMainKeys).toEqual([]);
      expect(result.payload.unknownTagOrdinals).toEqual([]);
    });

    it('converts the manufactured timestamp', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.manufacturedAt).toMatch(/^2025-/);
    });
  });

  describe('official conformance vector 01 (Prusament PLA Galaxy Black)', () => {
    const result = decodeHex(VECTOR_01_PAYLOAD_HEX);

    it('decodes successfully', () => {
      expect(result.ok).toBe(true);
    });

    it('reads identity and the glitter tag', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.materialType).toBe('PLA');
      expect(result.payload.materialName).toBe('PLA Prusa Galaxy Black');
      expect(result.payload.brandName).toBe('Prusament');
      // Ordinal 23. MATERIAL_TAGS[23] is 'matte' -- the exact silent mis-decode
      // the ordinal table prevents.
      expect(result.payload.tags).toContain('glitter');
      expect(result.payload.tags).not.toContain('matte');
    });

    it('reads the 1kg nominal weight', () => {
      if (!result.ok) throw new Error(result.message);
      expect(result.payload.nominalNetWeightG).toBe(1000);
    });
  });

  describe('edge cases', () => {
    it('rejects an empty payload', () => {
      const result = decodeOpenPrintTag(new Uint8Array());
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reason).toBe('empty');
    });

    it('rejects malformed CBOR', () => {
      const result = decodeOpenPrintTag(Uint8Array.from([0xbf, 0x01]));
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reason).toBe('malformed-cbor');
    });

    it('rejects a meta section that is not a map', () => {
      // 0x01 is the integer 1, not a map.
      const result = decodeOpenPrintTag(Uint8Array.from([0x01, 0xa0]));
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.reason).toBe('meta-not-a-map');
    });

    it('handles a payload with no aux region', () => {
      const result = decodeHex(MINIMAL_NO_AUX_PAYLOAD_HEX);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.payload.materialType).toBe('PLA');
      expect(result.payload.materialName).toBe('Test');
      expect(result.payload.aux.consumedWeightG).toBeUndefined();
    });

    it('skips unknown field keys and tag ordinals rather than failing', () => {
      const result = decodeHex(UNKNOWN_KEYS_PAYLOAD_HEX);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.payload.materialType).toBe('PLA');
      expect(result.payload.tags).toEqual(['glitter']);
      expect(result.payload.unknownTagOrdinals).toEqual([200]);
      expect(result.payload.unknownMainKeys).toEqual([9999]);
      expect(result.warnings.join(' ')).toMatch(/9999/);
    });
  });

  /** A tag as a printer would write it: meta, then each region at its offset. */
  function tag(main: unknown, { aux, offsets = {} }: { aux?: Uint8Array; offsets?: object } = {}) {
    const MAIN_AT = 16;
    const mainBytes = encode(main);
    const auxAt = MAIN_AT + mainBytes.length;
    const meta = encode(
      new Map(
        Object.entries({ 1: MAIN_AT, ...(aux && { 2: auxAt }), ...offsets }).map(([key, value]) => [
          Number(key),
          value,
        ]),
      ),
    );
    const bytes = new Uint8Array(auxAt + (aux?.length ?? 0));
    bytes.set(meta);
    bytes.set(mainBytes, MAIN_AT);
    if (aux) bytes.set(aux, auxAt);
    return decodeOpenPrintTag(bytes);
  }
  const PLA = new Map<number, unknown>([[9, 0]]);

  describe('what a printer has used', () => {
    it('is read from the aux region', () => {
      const result = tag(PLA, { aux: encode(new Map([[0, 120.5]])) });
      expect(result).toMatchObject({ ok: true, payload: { aux: { consumedWeightG: 120.5 } } });
    });

    it.each([
      ['cannot be decoded', { aux: Uint8Array.from([0xbf, 0x01]) }],
      ['is not a map', { aux: encode(7) }],
      ['is said to be outside the tag', { offsets: { 2: 9999 } }],
    ])('is left out, with the rest of the tag kept, when that region %s', (_problem, options) => {
      const result = tag(PLA, options);
      expect(result).toMatchObject({ ok: true, payload: { materialType: 'PLA', aux: {} } });
      expect(result.ok && result.warnings).toHaveLength(1);
    });
  });

  describe('a damaged tag', () => {
    it.each([
      ['points outside itself', () => tag(PLA, { offsets: { 1: 9999 } }), 'region-out-of-bounds'],
      ['points before its start', () => tag(PLA, { offsets: { 1: -4 } }), 'region-out-of-bounds'],
      ['has no main region', () => tag(5), 'main-not-a-map'],
    ])('is refused when it %s', (_problem, decode, reason) => {
      expect(decode()).toMatchObject({ ok: false, reason });
    });

    it('loses only the facts that make no sense', () => {
      const result = tag(
        new Map<number, unknown>([
          [0, Uint8Array.from([1, 2, 3])], // a UUID is 16 bytes
          [9, 999], // no such material
          [10, ''],
          [11, 'Prusament'],
          [14, -5], // before 1970
          [16, 'heavy'],
          [19, Uint8Array.from([255])], // a color is at least 3 bytes
          [28, ['x', 23]],
        ]),
      );
      expect(result).toMatchObject({
        ok: true,
        payload: { brandName: 'Prusament', tags: ['glitter'], filamentDiameterMm: 1.75 },
        warnings: ['Unknown material_type ordinal 999.'],
      });
      if (!result.ok) return;
      const { instanceUuid, materialType, materialName, manufacturedAt } = result.payload;
      const { nominalNetWeightG, primaryColorHex } = result.payload;
      expect([instanceUuid, materialType, materialName, manufacturedAt]).toEqual(
        Array(4).fill(undefined),
      );
      expect([nominalNetWeightG, primaryColorHex]).toEqual([undefined, undefined]);
    });
  });

  it('reads a barcode whether it was written as a number or as text', () => {
    expect(tag(new Map([[4, 8594173675001n]]))).toMatchObject({
      payload: { gtin: '8594173675001' },
    });
    expect(tag(new Map([[4, '08594173675001']]))).toMatchObject({
      payload: { gtin: '08594173675001' },
    });
  });

  it('reads the ID that will match a rescanned spool to its record', () => {
    const uuid = Uint8Array.from({ length: 16 }, (_, i) => i + 1);
    expect(tag(new Map([[0, uuid]]))).toMatchObject({
      payload: { instanceUuid: '01020304-0506-0708-090a-0b0c0d0e0f10' },
    });
  });
});
