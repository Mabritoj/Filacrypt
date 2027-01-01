import type { Spool } from '../../api/types';
import type { FilamentNeed, Print } from './needs';

/** Weights are never exact: a spool that would end with less than this may run out. */
const CLOSE_CALL_G = 15;
/** A gram too little is no reason to look for another spool. */
const TOLERANCE_G = 0.5;
/** Tries before settling for a good enough way to divide the prints. */
const MAX_TRIES = 20_000;

/** What one spool is for. */
export interface SpoolUse {
  spool: Spool;
  /** What it has for this filament: what's left, less what another one of the project takes. */
  availableG: number;
  grams: number;
  /** The prints made from it, whole or in part. */
  prints: string[];
  /** It would end up nearly empty. */
  isCloseCall: boolean;
}

/** A print that no single spool has enough for, so it needs a change of spool partway. */
export interface SplitPrint {
  name: string;
  /** In the order they are used up. */
  spools: Spool[];
}

export type NeedStatus =
  /** Everything that needs it is printed. */
  | 'printed'
  /** No spool chosen. */
  | 'open'
  | 'short'
  | 'ready'
  /** Spools are chosen, and it isn't known if they are enough. */
  | 'chosen';

export interface AllocatedNeed extends FilamentNeed {
  status: NeedStatus;
  uses: SpoolUse[];
  splits: SplitPrint[];
  /** The prints that the chosen spools don't have enough for. */
  unmet: string[];
  /** How much more it takes than the chosen spools have. */
  missingG: number;
}

/** Divides whole prints over spools: for each print its spool, or `undefined` when they can't all be whole. */
function fitWhole(prints: Print[], capacities: number[]): number[] | undefined {
  const left = [...capacities];
  const chosen: number[] = [];
  let tries = 0;

  function place(at: number): boolean {
    if (at === prints.length) return true;
    const tried = new Set<number>();
    for (let i = 0; i < left.length; i++) {
      // Two spools with as much left are the same to try.
      if (left[i] + TOLERANCE_G < prints[at].grams || tried.has(left[i])) continue;
      if (++tries > MAX_TRIES) return false;
      tried.add(left[i]);
      left[i] -= prints[at].grams;
      chosen[at] = i;
      if (place(at + 1)) return true;
      left[i] += prints[at].grams;
    }
    return false;
  }
  return place(0) ? chosen : undefined;
}

/** Which print gets which spool. Whole prints first; only what doesn't fit on one spool is divided. */
function divide(prints: Print[], spools: Spool[], available: number[]) {
  const largestFirst = [...prints].sort((a, b) => b.grams - a.grams);
  const left = [...available];
  const uses = spools.map(() => ({ grams: 0, prints: [] as string[], runsOut: false }));
  const splits: SplitPrint[] = [];
  const unmet: string[] = [];
  const take = (i: number, { name }: Print, grams: number) => {
    left[i] -= grams;
    uses[i].grams += grams;
    uses[i].prints.push(name);
  };

  const whole = fitWhole(largestFirst, available);
  if (whole) {
    largestFirst.forEach((print, at) => take(whole[at], print, print.grams));
    return { uses, splits, unmet };
  }

  const toSplit = largestFirst.filter((print) => {
    // The one it fits on most tightly, which leaves the most room for the next.
    const best = left
      .map((grams, i) => ({ grams, i }))
      .filter(({ grams }) => grams + TOLERANCE_G >= print.grams)
      .sort((a, b) => a.grams - b.grams)[0];
    if (best) take(best.i, print, print.grams);
    return !best;
  });
  for (const print of toSplit) {
    let rest = print.grams;
    const from: number[] = [];
    // Most left first: the fewest changes.
    for (const i of left.map((_, at) => at).sort((a, b) => left[b] - left[a])) {
      if (rest <= TOLERANCE_G || left[i] <= TOLERANCE_G) break;
      const grams = Math.min(rest, left[i]);
      take(i, print, grams);
      rest -= grams;
      from.push(i);
    }
    // Used up on purpose, except the one that finishes it.
    from.slice(0, rest <= TOLERANCE_G ? -1 : undefined).forEach((i) => (uses[i].runsOut = true));
    if (rest > TOLERANCE_G) unmet.push(print.name);
    else if (from.length > 1) {
      splits.push({ name: print.name, spools: from.map((i) => spools[i]) });
    }
  }
  return { uses, splits, unmet };
}

/**
 * Whether the spools chosen for each filament are enough, and which prints to
 * make from which. A spool that is chosen for two of them is only counted once.
 */
export function allocate(needs: FilamentNeed[], spools: Spool[]): AllocatedNeed[] {
  const byId = new Map(spools.map((spool) => [spool.id, spool]));
  const taken = new Map<string, number>();

  return needs.map((need) => {
    const chosen = need.spoolIds.flatMap((id) => byId.get(id) ?? []);
    const available = chosen.map(({ id, remainingWeightG }) =>
      Math.max(0, remainingWeightG - (taken.get(id) ?? 0)),
    );
    const { uses, splits, unmet } = divide(need.prints, chosen, available);
    chosen.forEach(({ id }, i) => taken.set(id, (taken.get(id) ?? 0) + uses[i].grams));

    const missing = need.grams - available.reduce((sum, grams) => sum + grams, 0);
    const missingG = missing > TOLERANCE_G ? missing : 0;
    const status: NeedStatus =
      need.prints.length + need.uncounted.length === 0
        ? 'printed'
        : chosen.length === 0
          ? 'open'
          : missingG > 0
            ? 'short'
            : need.uncounted.length > 0
              ? 'chosen'
              : 'ready';

    return {
      ...need,
      status,
      splits,
      unmet,
      missingG: status === 'short' || status === 'open' ? missingG : 0,
      uses: chosen.map((spool, i) => ({
        spool,
        availableG: available[i],
        grams: uses[i].grams,
        prints: uses[i].prints,
        isCloseCall:
          missingG === 0 &&
          uses[i].grams > 0 &&
          !uses[i].runsOut &&
          available[i] - uses[i].grams < CLOSE_CALL_G,
      })),
    };
  });
}
