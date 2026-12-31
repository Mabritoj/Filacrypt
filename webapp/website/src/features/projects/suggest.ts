import type { Spool } from '../../api/types';
import { CLOSE_COLOR, colorDistance } from '../../utils/color';
import { sameFilament } from '../printers/printers';
import type { AllocatedNeed } from './allocate';

export interface Suggestions {
  /** The same material in a color that passes for it, best first. */
  close: Spool[];
  sameMaterial: Spool[];
  others: Spool[];
}

/** The color to look for. One the slicer filled in says nothing; the first spool chosen does. */
export const wantedColor = ({
  colorHex,
  isStarterColor,
  uses,
}: Pick<AllocatedNeed, 'colorHex' | 'isStarterColor' | 'uses'>): string | undefined =>
  isStarterColor ? uses[0]?.spool.colorHex : colorHex;

/** How far a spool's color is from what's asked for. Unknown on either side is never close. */
const distanceTo = (colorHex: string | undefined, spool: Spool) =>
  colorHex && spool.colorHex ? colorDistance(colorHex, spool.colorHex) : Infinity;

/**
 * The spools to choose from for a filament, best first. After the first one,
 * those that look like it come first, so the join shows least. Of spools with
 * the same filament, the one with the least left that is enough leads, to use
 * up what's open; if none is, the fullest.
 */
export function suggestSpools(
  need: AllocatedNeed,
  needs: AllocatedNeed[],
  spools: Spool[],
): Suggestions {
  const promised = new Map<string, number>();
  for (const { key, uses } of needs) {
    if (key === need.key) continue;
    for (const { spool, grams } of uses) {
      promised.set(spool.id, (promised.get(spool.id) ?? 0) + grams);
    }
  }
  const hasGrams = need.prints.length > 0;
  const wantedG = need.missingG;
  const chosen = need.uses.map(({ spool }) => spool);
  const last = chosen.at(-1);
  const wanted = wantedColor(need);

  const candidates = spools
    .filter(
      ({ id, status }) =>
        status !== 'empty' && status !== 'archived' && !need.spoolIds.includes(id),
    )
    .map((spool) => {
      const left = spool.remainingWeightG - (promised.get(spool.id) ?? 0);
      return {
        spool,
        left,
        isEnough: left >= wantedG,
        isChosenKind: chosen.some((other) => sameFilament(other, spool)),
        isMaterial: !need.materialType || spool.materialType === need.materialType,
        distance: distanceTo(wanted, spool),
        distanceToLast: distanceTo(last?.colorHex ?? wanted, spool),
      };
    })
    .sort(
      (a, b) =>
        Number(b.isChosenKind) - Number(a.isChosenKind) ||
        // Infinity less infinity isn't a number.
        (a.distanceToLast === b.distanceToLast ? 0 : a.distanceToLast - b.distanceToLast) ||
        Number(b.isEnough) - Number(a.isEnough) ||
        (a.isEnough ? a.left - b.left : b.left - a.left),
    );

  const isClose = (candidate: (typeof candidates)[number]) =>
    candidate.isMaterial && candidate.distance <= CLOSE_COLOR && (!hasGrams || candidate.left > 0);
  const rest = candidates.filter((candidate) => !isClose(candidate));
  const spoolsOf = (list: typeof candidates) => list.map(({ spool }) => spool);
  return {
    close: spoolsOf(candidates.filter(isClose)),
    sameMaterial: need.materialType ? spoolsOf(rest.filter(({ isMaterial }) => isMaterial)) : [],
    others: spoolsOf(rest.filter(({ isMaterial }) => !need.materialType || !isMaterial)),
  };
}
