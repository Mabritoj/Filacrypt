import type { Printer, Spool } from '../../api/types';

/** One slot in the printer's own word: "slot 2", "tool 2". */
export const slotLabel = (printer: Printer, slot: number) => `${printer.slotWord} ${slot}`;

/** Where a slot is: "MK3.9, slot 2", or only the name of a printer with one slot. */
export const placeLabel = (printer: Printer, slot: number) =>
  printer.slotCount === 1 ? printer.name : `${printer.name}, ${slotLabel(printer, slot)}`;

/** The printer and slot a spool is in, going by the printers. */
export function findSpool(printers: Printer[], spoolId: string) {
  for (const printer of printers) {
    const loaded = printer.slots.find((slot) => slot.spoolId === spoolId);
    if (loaded) return { printer, ...loaded };
  }
  return undefined;
}

const filamentKey = ({ brand, materialName, materialType }: Spool) =>
  JSON.stringify([brand, materialName, materialType].map((part) => part.trim().toLowerCase()));

/** The same brand, name and material: another spool of the same thing. */
export const sameFilament = (a: Spool, b: Spool) => filamentKey(a) === filamentKey(b);

/** The spools another one could be mistaken for, having the same brand, name and material. */
export function findLookalikes(spools: Spool[]): Set<string> {
  const seen = new Map<string, number>();
  for (const spool of spools) seen.set(filamentKey(spool), (seen.get(filamentKey(spool)) ?? 0) + 1);
  return new Set(
    spools.filter((spool) => (seen.get(filamentKey(spool)) ?? 0) > 1).map(({ id }) => id),
  );
}
