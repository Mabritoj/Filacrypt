import type { describeFilament } from './settings';
import type { ParsedFilament } from './types';

/** Parts are named after the file they came from. */
const MODEL_ENDING = /\.(3mf|amf|obj|stl|stp|step)$/i;

/** What happens at a height: another filament by hand, with its color, or another tool, without one. */
export interface Change {
  index: number;
  bed: number;
  colorHex?: string;
}

/** Collects which filaments a project uses: for which parts, and on which beds. */
export class FilamentUse {
  private readonly used = new Map<number, { parts: Set<string>; beds: Set<number> }>();

  mark(index: number, beds: number[], part?: string) {
    if (index < 1) return;
    const filament = this.used.get(index) ?? { parts: new Set(), beds: new Set() };
    if (part) filament.parts.add(part.replace(MODEL_ENDING, ''));
    beds.forEach((bed) => filament.beds.add(bed));
    this.used.set(index, filament);
  }

  /** The filament of the purge tower. A bed with one filament has nothing to wipe. */
  markTower(index: number, areBedsKnown: boolean) {
    const all = [...this.used.values()].flatMap(({ beds }) => [...beds]);
    const wiped = [...new Set(all.filter((bed, i) => all.indexOf(bed) !== i))];
    if (this.used.size > 1 && (wiped.length > 0 || !areBedsKnown)) this.mark(index, wiped);
  }

  /** One entry per filament, and one more for each color it's changed to by hand. */
  list(
    describe: (index: number) => ReturnType<typeof describeFilament>,
    changes: Change[],
    areBedsKnown: boolean,
  ): ParsedFilament[] {
    const onBeds = (beds: Iterable<number>) =>
      areBedsKnown ? { onBeds: [...new Set(beds)].sort((a, b) => a - b) } : {};

    return [...this.used]
      .sort(([a], [b]) => a - b)
      .flatMap(([index, { parts, beds }]) => {
        const filament = { index, ...describe(index), parts: [...parts], ...onBeds(beds) };
        const own = changes.filter((change) => change.index === index);
        const colors = new Set(own.flatMap(({ colorHex }) => colorHex ?? []));
        colors.delete(filament.colorHex ?? '');
        return [
          filament,
          ...[...colors].map((colorHex) => ({
            ...filament,
            colorHex,
            isStarterColor: undefined,
            ...onBeds(own.filter((change) => change.colorHex === colorHex).map(({ bed }) => bed)),
          })),
        ];
      });
  }
}
