import type { Print } from 'print-service';
import type { PrinterWithSlots } from 'printer-service';
import { printProgress, projectNeeds, type ProjectWithFiles } from 'project-service';
import { colorFamily, type Spool, type SpoolSummary } from 'spool-service';
import type { UsageEvent } from 'usage-service';
import type { PrintFilters } from './input.js';
import { localDay, localTime } from './days.js';

/**
 * What the tools tell the model: names instead of IDs, days as they are where
 * the person is, and sums already made. Who added or logged something is left
 * out, because it is only known by an ID.
 */

/** The most spools, prints or events listed one by one. The sums are always over all of them. */
const MOST_LISTED = 50;

type SpoolsById = Map<string, Spool>;

const round = (grams: number) => Math.round(grams * 10) / 10;
const sum = (values: number[]) => round(values.reduce((total, value) => total + value, 0));
export const includes = (name: string, part = '') => name.toLowerCase().includes(part.toLowerCase());

/** "Prusament Galaxy Black (PLA)" */
const spoolName = ({ brand, materialName, materialType }: Spool) => `${brand} ${materialName} (${materialType})`;

/** "slot 2", or nothing for a printer with only one. */
const place = (slotWord: string | undefined, slot: number | undefined) => (slotWord && slot ? { [slotWord]: slot } : {});

/** Where a spool is loaded: "MK3.9, slot 2". */
export function loadedIn({ loadedInPrinterId, loadedInSlot }: Pick<Spool, 'loadedInPrinterId' | 'loadedInSlot'>, printers: PrinterWithSlots[]): string | undefined {
  const printer = printers.find(({ id }) => id === loadedInPrinterId);
  if (!printer) return undefined;
  return printer.slotCount > 1 ? `${printer.name}, ${printer.slotWord} ${loadedInSlot}` : printer.name;
}

/** The spools to name one by one: those with the most filament left, or the least when the question is what runs low. */
export function pickSpools(found: SpoolSummary[], leastFirst = false) {
  const inOrder = [...found].sort((a, b) => (leastFirst ? 1 : -1) * (a.remainingWeightG - b.remainingWeightG));
  return {
    listed: inOrder.slice(0, MOST_LISTED),
    totals: {
      count: found.length,
      totalRemainingG: Math.round(found.reduce((total, { remainingWeightG }) => total + remainingWeightG, 0)),
      ...(found.length > MOST_LISTED
        ? {
            note:
              `Only the ${MOST_LISTED} with the ${leastFirst ? 'least' : 'most'} filament left are listed. ` +
              `The totals are for all ${found.length}. Search for something narrower to see others.`,
          }
        : {}),
    },
  };
}

export const describePrinter = ({ name, slotCount, slotWord, slots }: PrinterWithSlots, spools: SpoolsById, timeZone: string) => ({
  name,
  slotCount,
  slots: Array.from({ length: slotCount }, (_, i) => i + 1).map((slot) => {
    const loaded = slots.find((other) => other.slot === slot);
    const spool = loaded && spools.get(loaded.spoolId);
    return {
      ...place(slotWord, slot),
      ...(spool
        ? { spool: spoolName(spool), colorHex: spool.colorHex, remainingWeightG: spool.remainingWeightG, loadedAt: localTime(loaded.loadedAt, timeZone) }
        : { spool: null }),
    };
  }),
});

const needsSpool = ({ parts }: Print) => parts.some(({ charges }) => charges.some(({ spoolId }) => spoolId === null));

/** The prints someone asked about, by the days where they are. */
export function pickPrints(prints: Print[], { from, to, nameContains, printerNameContains, needsSpoolOnly }: PrintFilters, timeZone: string): Print[] {
  return prints.filter((print) => {
    const day = localDay(print.endedAt, timeZone);
    return (
      (!from || day >= from) &&
      (!to || day <= to) &&
      includes(print.name, nameContains) &&
      includes(print.printerName, printerNameContains) &&
      (!needsSpoolOnly || needsSpool(print))
    );
  });
}

/** Adds up by a name, the most first. */
function totals(entries: [name: string, amount: number][]): Record<string, number> {
  const all = new Map<string, number>();
  for (const [name, amount] of entries) all.set(name, round((all.get(name) ?? 0) + amount));
  return Object.fromEntries([...all].sort(([, a], [, b]) => b - a));
}

export function describePrints(prints: Print[], spools: SpoolsById, timeZone: string) {
  const used = prints.flatMap(({ parts }) =>
    parts.flatMap(({ materialType, charges }) =>
      charges.map(({ spoolId, usedWeightG }) => ({ material: spools.get(spoolId ?? '')?.materialType ?? materialType ?? 'unknown', usedWeightG })),
    ),
  );
  return {
    count: prints.length,
    countByOutcome: totals(prints.map(({ outcome }) => [outcome, 1])),
    usedG: sum(used.map(({ usedWeightG }) => usedWeightG)),
    usedGByMaterial: totals(used.map(({ material, usedWeightG }) => [material, usedWeightG])),
    ...(prints.length > MOST_LISTED ? { note: `Only the latest ${MOST_LISTED} are listed. The totals are for all ${prints.length}.` } : {}),
    prints: prints.slice(0, MOST_LISTED).map(({ name, printerName, slotWord, outcome, startedAt, endedAt, parts }) => ({
      name,
      printer: printerName,
      outcome,
      ...(startedAt ? { startedAt: localTime(startedAt, timeZone) } : {}),
      endedAt: localTime(endedAt, timeZone),
      used: parts.flatMap(({ slot, charges }) =>
        charges.map(({ spoolId, usedWeightG }) => {
          const spool = spools.get(spoolId ?? '');
          const name = spoolId === null ? 'not chosen yet' : spool ? spoolName(spool) : 'a deleted spool';
          return { ...place(slotWord, slot), spool: name, usedG: round(usedWeightG) };
        }),
      ),
    })),
  };
}

/** `events` come oldest first. */
export function describeHistory(spool: Spool, events: UsageEvent[], timeZone: string) {
  const prints = events.filter(({ printId }) => printId !== undefined);
  return {
    spool: spoolName(spool),
    remainingWeightG: spool.remainingWeightG,
    prints: prints.length,
    usedByPrintsG: sum(prints.map(({ usedWeightG = 0 }) => usedWeightG)),
    ...(events.length > MOST_LISTED ? { note: `Only the latest ${MOST_LISTED} of ${events.length} events are listed. The totals are for all of them.` } : {}),
    events: events
      .slice(-MOST_LISTED)
      .reverse()
      .map(({ printId, printJobName, printerName, slotWord, slot, outcome, durationMin, usedWeightG, remainingWeightG, occurredAt, flags }) => ({
        at: localTime(occurredAt, timeZone),
        ...(printId === undefined
          ? { what: usedWeightG === undefined ? 'spool added' : 'weight set by hand' }
          : { what: 'print', name: printJobName, printer: printerName, ...place(slotWord, slot), outcome, durationMin, flags }),
        // Negative when the spool turned out to have more than was thought.
        usedG: usedWeightG,
        leftG: remainingWeightG,
      })),
  };
}

/** A gram too little is no reason to look for another spool. As on the project page (features/projects/allocate.ts). */
const TOLERANCE_G = 0.5;

/** What a project still needs, and whether the spools chosen for it have that. One chosen for two filaments is counted once. */
function describeNeeds(project: ProjectWithFiles, spools: SpoolsById) {
  const taken = new Map<string, number>();
  return projectNeeds(project).map(({ colorHex, materialType, isStarterColor, parts, grams, prints, uncounted, spoolIds }) => {
    const chosen = spoolIds.flatMap((id) => spools.get(id) ?? []);
    let missing = grams;
    for (const { id, remainingWeightG } of chosen) {
      const takes = Math.min(Math.max(0, missing), Math.max(0, remainingWeightG - (taken.get(id) ?? 0)));
      taken.set(id, (taken.get(id) ?? 0) + takes);
      missing -= takes;
    }
    const isShort = missing > TOLERANCE_G;
    const status =
      prints + uncounted.length === 0
        ? 'printed'
        : chosen.length === 0
          ? 'no spool chosen'
          : isShort
            ? 'chosen spools are not enough'
            : uncounted.length > 0
              ? 'spool chosen, but not every file says how many grams it takes'
              : 'chosen spools are enough';
    return {
      filament: { color: colorFamily(colorHex) ?? 'unknown', colorHex, materialType: materialType ?? 'unknown' },
      // Nobody has said yet that it's the one they want.
      ...(isStarterColor ? { colorIsOnlyADefault: true } : {}),
      status,
      stillToPrintG: round(grams),
      ...(isShort && chosen.length > 0 ? { missingG: round(missing) } : {}),
      ...(uncounted.length > 0 ? { gramsUnknownFor: uncounted } : {}),
      parts,
      chosenSpools: chosen.map((spool) => ({ spool: spoolName(spool), remainingWeightG: spool.remainingWeightG })),
    };
  });
}

/** A project in a list: enough to answer what is ready, without every part. */
export function describeProjectBriefly(project: ProjectWithFiles, spools: SpoolsById, timeZone: string) {
  const progress = printProgress(project);
  return {
    projectId: project.id,
    name: project.name,
    lastChangedAt: localTime(project.updatedAt, timeZone),
    prints: progress.reduce((total, { copies }) => total + copies, 0),
    printed: progress.reduce((total, { printed }) => total + printed, 0),
    filaments: describeNeeds(project, spools).map(({ filament, status, stillToPrintG }) => ({ filament, status, stillToPrintG })),
  };
}

export const describeProject = (project: ProjectWithFiles, spools: SpoolsById, timeZone: string) => ({
  name: project.name,
  createdAt: localTime(project.createdAt, timeZone),
  lastChangedAt: localTime(project.updatedAt, timeZone),
  files: printProgress(project),
  filaments: describeNeeds(project, spools),
});
