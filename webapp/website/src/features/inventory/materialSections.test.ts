import { describe, expect, it } from 'vitest';
import { mockSpools } from '../../api/mock/spools';
import type { MaterialType, Spool } from '../../api/types';
import { sectionsOnPage, sectionSpools, toMaterialOrder } from './materialSections';
import { moveItem } from './useSectionDrag';

let nextId = 0;
function spoolsOf(...types: MaterialType[]): Spool[] {
  return types.map((materialType) => ({ ...mockSpools[0], id: `s${nextId++}`, materialType }));
}

function titles(spools: Spool[], materialOrder: MaterialType[] = [], visible = spools) {
  return sectionSpools({ spools, visible, materialOrder, lowStockThresholdG: 100 }).map(
    ({ title }) => title,
  );
}

/** What gets saved after moving the section at `from` to `to`. */
function drag(spools: Spool[], from: number, to: number, saved: MaterialType[] = []) {
  const sections = sectionSpools({
    spools,
    visible: spools,
    materialOrder: saved,
    lowStockThresholdG: 0,
  });
  const keys = sections.flatMap(({ key }) => (key === 'other' ? [] : [key]));
  return toMaterialOrder(sections, moveItem(keys, from, to), saved);
}

describe('sectionSpools', () => {
  it('puts the biggest section first', () => {
    const spools = spoolsOf('PC', 'PETG', 'PLA', 'PETG', 'PLA', 'PLA');
    expect(titles(spools)).toEqual(['PLA', 'PETG', 'PC']);
  });

  it('gives a few one-offs their own sections, but gathers a crowd of them', () => {
    expect(titles(spoolsOf('PLA', 'PLA', 'PETG', 'PC', 'ASA'))).toEqual([
      'PLA',
      'ASA',
      'PC',
      'PETG',
    ]);
    expect(titles(spoolsOf('PLA', 'PLA', 'PETG', 'PC', 'ASA', 'TPU'))).toEqual([
      'PLA',
      'Other materials',
    ]);
  });

  it('pulls a material out of "Other" once it has a second spool', () => {
    expect(titles(spoolsOf('PLA', 'PLA', 'PETG', 'PC', 'ASA', 'TPU', 'ABS', 'ASA'))).toEqual([
      'ASA',
      'PLA',
      'Other materials',
    ]);
  });

  it('does not say "Other" when there is nothing else', () => {
    expect(titles(spoolsOf('PLA', 'PC', 'ASA', 'PETG'))).toEqual(['All materials']);
  });

  it('follows the saved order, and keeps a placed one-off out of "Other"', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PETG', 'PC', 'ASA', 'TPU', 'ABS');
    expect(titles(spools, ['PETG', 'PLA'])).toEqual(['PETG', 'PLA', 'Other materials']);
  });

  it('drops sections with no matches without reshuffling the rest', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PETG', 'PETG', 'PC', 'ASA');
    const visible = spools.filter(({ materialType }) => materialType !== 'PETG');
    expect(titles(spools, [], visible.slice(1))).toEqual(['PLA', 'ASA', 'PC']);
  });

  it('lists low spools first, and totals what is visible', () => {
    const [a, b] = spoolsOf('PLA', 'PLA');
    const spools = [
      { ...a, materialName: 'Amber', remainingWeightG: 900 },
      { ...b, materialName: 'Zinc', remainingWeightG: 40 },
    ];
    const [section] = sectionSpools({
      spools,
      visible: spools,
      materialOrder: [],
      lowStockThresholdG: 100,
    });
    expect(section.spools.map(({ materialName }) => materialName)).toEqual(['Zinc', 'Amber']);
    expect(section).toMatchObject({ count: 2, remainingWeightG: 940 });
  });
});

describe('toMaterialOrder', () => {
  it('saves the sections in their new order', () => {
    expect(drag(spoolsOf('PLA', 'PLA', 'PETG', 'PC'), 2, 0)).toEqual(['PETG', 'PLA', 'PC']);
  });

  it('leaves "Other materials" out, so new one-offs still gather there', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PLA', 'TPU', 'TPU', 'PETG', 'PC', 'ASA', 'ABS');
    expect(drag(spools, 1, 0)).toEqual(['TPU', 'PLA']);
  });

  it('keeps the order even when the counts later change', () => {
    const order = drag(spoolsOf('PLA', 'PLA', 'PLA', 'PETG', 'PETG'), 1, 0);
    expect(titles(spoolsOf('PLA', 'PLA', 'PLA', 'PLA', 'PETG'), order)).toEqual(['PETG', 'PLA']);
  });

  it('remembers a placed material that has run out', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PC', 'PC');
    expect(drag(spools, 1, 0, ['TPU', 'PC'])).toEqual(['PLA', 'PC', 'TPU']);
  });

  it('moves only the sections on this page', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PLA', 'PLA', 'PETG', 'PETG', 'PETG', 'ASA', 'ASA');
    const sections = sectionSpools({
      spools,
      visible: spools,
      materialOrder: [],
      lowStockThresholdG: 0,
    });
    expect(toMaterialOrder(sections, ['ASA', 'PETG'], [])).toEqual(['PLA', 'ASA', 'PETG']);
  });
});

describe('sectionsOnPage', () => {
  it('splits a section across pages but keeps its whole count', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PLA', 'PETG', 'PETG');
    const sections = sectionSpools({
      spools,
      visible: spools,
      materialOrder: [],
      lowStockThresholdG: 0,
    });
    const shape = (start: number) =>
      sectionsOnPage(sections, start, 2).map(({ title, count, spools: s }) => [
        title,
        count,
        s.length,
      ]);
    expect(shape(0)).toEqual([['PLA', 3, 2]]);
    expect(shape(2)).toEqual([
      ['PLA', 3, 1],
      ['PETG', 2, 1],
    ]);
    expect(shape(4)).toEqual([['PETG', 2, 1]]);
  });
});
