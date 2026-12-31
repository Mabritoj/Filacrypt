import { expect, it } from 'vitest';
import { mockSpools } from '../../api/mock/spools';
import type { Spool } from '../../api/types';
import { allocate } from './allocate';
import type { FilamentNeed } from './needs';

const spool = (id: string, remainingWeightG: number): Spool => ({
  ...mockSpools[0],
  id,
  remainingWeightG,
});

/** Prints called a, b, c… of these grams, from these spools. */
function need(grams: number[], spoolIds: string[], more: Partial<FilamentNeed> = {}): FilamentNeed {
  return {
    key: 'black',
    parts: [],
    prints: grams.map((amount, i) => ({ name: 'abcdef'[i], grams: amount })),
    grams: grams.reduce((sum, amount) => sum + amount, 0),
    uncounted: [],
    spoolIds,
    ...more,
  };
}

/** The result in short: its status and what each spool prints. */
function outcome(wanted: FilamentNeed, ...spools: Spool[]) {
  const [{ status, missingG, uses, splits }] = allocate([wanted], spools);
  return {
    status,
    missingG,
    uses: Object.fromEntries(uses.map((use) => [use.spool.id, use.prints.join('')])),
    splits: splits.map(
      ({ name, spools: from }) => `${name}: ${from.map(({ id }) => id).join(' ')}`,
    ),
    close: uses.filter(({ isCloseCall }) => isCloseCall).map((use) => use.spool.id),
  };
}

it('is ready with one spool that has enough', () => {
  expect(outcome(need([260], ['x']), spool('x', 720))).toEqual({
    status: 'ready',
    missingG: 0,
    uses: { x: 'a' },
    splits: [],
    close: [],
  });
});

it('says how much is missing', () => {
  expect(outcome(need([260], ['x']), spool('x', 210))).toMatchObject({
    status: 'short',
    missingG: 50,
    close: [],
  });
  expect(outcome(need([260], []))).toMatchObject({ status: 'open', missingG: 260 });
});

it('keeps prints whole when they can be, also when the obvious way doesn’t work', () => {
  // Filling x first with 60 and 30 leaves no whole place for the rest.
  expect(
    outcome(need([60, 50, 50, 30], ['x', 'y']), spool('x', 100), spool('y', 90)),
  ).toMatchObject({
    status: 'ready',
    uses: { x: 'bc', y: 'ad' },
    splits: [],
  });
});

it('names the print that needs a change of spool when they can’t', () => {
  expect(outcome(need([260], ['x', 'y']), spool('x', 210), spool('y', 400))).toMatchObject({
    status: 'ready',
    uses: { x: '', y: 'a' },
    splits: [],
  });
  expect(outcome(need([260], ['x', 'y']), spool('x', 210), spool('y', 100))).toMatchObject({
    status: 'ready',
    splits: ['a: x y'],
    // x is used up on purpose, and y has 50 g left.
    close: [],
  });
});

it('warns when a spool would end nearly empty', () => {
  expect(outcome(need([260], ['x']), spool('x', 270)).close).toEqual(['x']);
  expect(outcome(need([260], ['x']), spool('x', 275)).close).toEqual([]);
  // Half a gram isn't worth another spool.
  expect(outcome(need([260.4], ['x']), spool('x', 260))).toMatchObject({
    status: 'ready',
    close: ['x'],
  });
});

it('counts a spool once when two filaments use it', () => {
  const [first, second] = allocate(
    [need([200], ['x']), need([200], ['x'], { key: 'gray' })],
    [spool('x', 300)],
  );
  expect(first.status).toBe('ready');
  expect(second).toMatchObject({ status: 'short', missingG: 100 });
  expect(second.uses[0].availableG).toBe(100);
});

it('doesn’t judge what it can’t count', () => {
  const unknown = { uncounted: ['lamp.3mf'] };
  expect(outcome(need([], ['x'], unknown), spool('x', 5)).status).toBe('chosen');
  expect(outcome(need([100], ['x'], unknown), spool('x', 500)).status).toBe('chosen');
  expect(outcome(need([100], ['x'], unknown), spool('x', 50)).status).toBe('short');
  expect(outcome(need([], []), spool('x', 5)).status).toBe('printed');
});

it('leaves out a spool that is gone from the inventory', () => {
  expect(outcome(need([100], ['gone'])).status).toBe('open');
});

it('settles for a good enough answer with many prints and spools', () => {
  const spools = Array.from({ length: 10 }, (_, i) => spool(`s${i}`, 101 + i));
  const prints = Array.from({ length: 200 }, (_, i) => 5 + (i % 7) / 10);
  const started = performance.now();
  const [{ missingG, uses, grams }] = allocate(
    [
      need(
        prints,
        spools.map(({ id }) => id),
      ),
    ],
    spools,
  );
  expect(performance.now() - started).toBeLessThan(500);
  const total = spools.reduce((sum, { remainingWeightG }) => sum + remainingWeightG, 0);
  // What's left on a spool is less than any print.
  expect(
    Math.abs(uses.reduce((sum, use) => sum + use.grams, 0) - Math.min(total, grams)),
  ).toBeLessThan(5);
  expect(missingG).toBeCloseTo(Math.max(0, grams - total));
});
