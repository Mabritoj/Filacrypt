import { useMemo, useState } from 'react';
import type { MaterialType, Printer, Spool } from '../../api/types';
import { findLookalikes, findSpool, placeLabel } from './printers';

export interface SpoolChoice {
  spool: Spool;
  /** The printer and slot it is in, or where it's stored. */
  where?: string;
  isLoaded: boolean;
  hasLookalike: boolean;
}

export interface SpoolGroup {
  title: string;
  choices: SpoolChoice[];
}

export interface SpoolChoicesOptions {
  spools: Spool[];
  printers: Printer[];
  /** Puts the ones that match the search in groups. One without choices isn't shown. */
  group: (matching: SpoolChoice[]) => SpoolGroup[];
  /** A spool to leave out, such as the one that is there already. */
  exceptId?: string;
  /** Offer empty ones too, for something that was printed before they ran out. */
  withEmpty?: boolean;
}

/** These spools, in this order. */
export const pick = (choices: SpoolChoice[], ids: string[]): SpoolChoice[] =>
  ids.flatMap((id) => choices.find(({ spool }) => spool.id === id) ?? []);

/** The most likely ones first, under a title of their own, then the ones that aren't loaded. */
export const groupByPlace =
  (firstTitle: string, firstIds: string[]) =>
  (matching: SpoolChoice[]): SpoolGroup[] => {
    const first = pick(matching, firstIds);
    const rest = matching.filter((choice) => !first.includes(choice));
    return [
      { title: firstTitle, choices: first },
      { title: 'Not loaded', choices: rest.filter(({ isLoaded }) => !isLoaded) },
      { title: 'In another slot', choices: rest.filter(({ isLoaded }) => isLoaded) },
    ];
  };

/**
 * The spools someone can choose from, searchable and in groups. Archived ones are left out, and empty ones unless `withEmpty`.
 */
export function useSpoolChoices({
  spools,
  printers,
  group,
  exceptId,
  withEmpty = false,
}: SpoolChoicesOptions) {
  const [search, setSearch] = useState('');
  const [materials, setMaterials] = useState<MaterialType[]>([]);

  const choices = useMemo(() => {
    const usable = spools.filter(
      ({ id, status }) =>
        id !== exceptId && (withEmpty || status !== 'empty') && status !== 'archived',
    );
    const lookalikes = findLookalikes(spools);
    return usable
      .map((spool): SpoolChoice => {
        const place = findSpool(printers, spool.id);
        return {
          spool,
          where: place ? placeLabel(place.printer, place.slot) : spool.storageLocation,
          isLoaded: place !== undefined,
          hasLookalike: lookalikes.has(spool.id),
        };
      })
      .sort(
        (a, b) =>
          a.spool.materialName.localeCompare(b.spool.materialName, 'en', { sensitivity: 'base' }) ||
          a.spool.remainingWeightG - b.spool.remainingWeightG,
      );
  }, [spools, printers, exceptId, withEmpty]);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = choices.filter(({ spool, where = '' }) => {
    const { materialName, brand, materialType, batchLot = '' } = spool;
    const text = [materialName, brand, materialType, batchLot, where].join(' ').toLowerCase();
    return (
      (materials.length === 0 || materials.includes(materialType)) &&
      words.every((word) => text.includes(word))
    );
  });

  return {
    search,
    setSearch,
    materials,
    toggleMaterial: (material: MaterialType) =>
      setMaterials((current) =>
        current.includes(material)
          ? current.filter((item) => item !== material)
          : [...current, material],
      ),
    availableMaterials: [...new Set(choices.map(({ spool }) => spool.materialType))].sort(),
    /** False when there is nothing to choose from, whatever the search. */
    hasChoices: choices.length > 0,
    groups: group(matching).filter(({ choices: shown }) => shown.length > 0),
  };
}

export type SpoolChoices = ReturnType<typeof useSpoolChoices>;
