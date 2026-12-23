import { describe, expect, it } from 'vitest';
import { mockSpools } from '../../api/mock/spools';
import type { MaterialType, Spool } from '../../api/types';
import { orderMaterials, sectionsOnPage, sectionSpools, toMaterialOrder } from './materialSections';

let nextId = 0;
function spoolsOf(...types: MaterialType[]): Spool[] {
  return types.map((materialType) => ({ ...mockSpools[0], id: `s${nextId++}`, materialType }));
}

function titles(spools: Spool[], materialOrder: MaterialType[] = [], visible = spools) {
  return sectionSpools({ spools, visible, materialOrder, lowStockThresholdG: 100 }).map(
    ({ title }) => title,
  );
}

/** What the editor would save after dragging `from` to `to`. */
function drag(spools: Spool[], from: MaterialType, to: number, saved: MaterialType[] = []) {
  const list = orderMaterials(spools, saved);
  const [moved] = list.splice(
    list.findIndex(({ materialType }) => materialType === from),
    1,
  );
  list.splice(to, 0, moved);
  return toMaterialOrder(list, saved);
}

describe('sectionSpools', () => {
  it('puts the biggest section first and gathers one-offs at the end', () => {
    const spools = spoolsOf('PC', 'PETG', 'PLA', 'PETG', 'PLA', 'PLA', 'ASA');
    expect(titles(spools)).toEqual(['PLA', 'PETG', 'Other materials']);
  });

  it('gives a new material its own section once it has a second spool', () => {
    expect(titles(spoolsOf('PLA', 'PLA', 'ASA', 'PC'))).toEqual(['PLA', 'Other materials']);
    expect(titles(spoolsOf('PLA', 'PLA', 'ASA', 'PC', 'ASA'))).toEqual(['ASA', 'PLA', 'PC']);
  });

  it('names a lone leftover by its material instead of "Other"', () => {
    expect(titles(spoolsOf('PLA', 'PLA', 'PC'))).toEqual(['PLA', 'PC']);
  });

  it('does not say "Other" when there is nothing else', () => {
    expect(titles(spoolsOf('PLA', 'PC', 'ASA'))).toEqual(['All materials']);
  });

  it('follows the saved order, and gives a placed one-off its own section', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PETG', 'PC', 'ASA');
    expect(titles(spools, ['PETG', 'PLA'])).toEqual(['PETG', 'PLA', 'Other materials']);
  });

  it('drops sections with no matches without reshuffling the rest', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PETG', 'PETG', 'PC', 'ASA');
    const visible = spools.filter(({ materialType }) => materialType !== 'PETG');
    expect(titles(spools, [], visible.slice(1))).toEqual(['PLA', 'Other materials']);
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
  it('saves a one-off dragged above a bigger section, leaving other one-offs out', () => {
    expect(drag(spoolsOf('PLA', 'PLA', 'PETG', 'PC'), 'PETG', 0)).toEqual(['PETG', 'PLA']);
  });

  it('works when every material is a one-off', () => {
    expect(drag(spoolsOf('PLA', 'PETG', 'PC'), 'PLA', 0)).toEqual(['PLA']);
  });

  it('returns a one-off to "Other materials" when it is dragged back down', () => {
    const spools = spoolsOf('PLA', 'PLA', 'PETG', 'PC');
    expect(drag(spools, 'PETG', 2, ['PETG', 'PLA'])).toEqual(['PLA']);
  });

  it('keeps the order of bigger sections even when the counts later change', () => {
    const order = drag(spoolsOf('PLA', 'PLA', 'PLA', 'PETG', 'PETG'), 'PETG', 0);
    expect(titles(spoolsOf('PLA', 'PLA', 'PLA', 'PLA', 'PETG'), order)).toEqual(['PETG', 'PLA']);
  });

  it('remembers a placed material that has run out', () => {
    const order = drag(spoolsOf('PLA', 'PLA', 'PC', 'PC'), 'PLA', 0, ['TPU', 'PC']);
    expect(order).toEqual(['PLA', 'PC', 'TPU']);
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
