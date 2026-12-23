import type { MaterialType, Spool } from '../../api/types';

export interface MaterialSummary {
  materialType: MaterialType;
  count: number;
  remainingWeightG: number;
}

export interface MaterialSection {
  /** A material type, or `other` for the shared section of one-off materials. */
  key: MaterialType | 'other';
  title: string;
  /** Every spool in the section that matches, not only those on this page. */
  count: number;
  remainingWeightG: number;
  spools: Spool[];
}

function summarize(spools: Spool[]): Map<MaterialType, MaterialSummary> {
  const byMaterial = new Map<MaterialType, MaterialSummary>();
  for (const { materialType, remainingWeightG } of spools) {
    const summary = byMaterial.get(materialType) ?? { materialType, count: 0, remainingWeightG: 0 };
    summary.count += 1;
    summary.remainingWeightG += remainingWeightG;
    byMaterial.set(materialType, summary);
  }
  return byMaterial;
}

function biggestFirst(a: MaterialSummary, b: MaterialSummary): number {
  return b.count - a.count || a.materialType.localeCompare(b.materialType);
}

/**
 * Every material on the shelf, in display order: the ones the user has placed,
 * then the rest with the biggest first.
 */
export function orderMaterials(spools: Spool[], materialOrder: MaterialType[]): MaterialSummary[] {
  const summaries = summarize(spools);
  const placed = materialOrder.flatMap((type) => summaries.get(type) ?? []);
  const placedTypes = new Set(materialOrder);
  const rest = [...summaries.values()].filter(({ materialType }) => !placedTypes.has(materialType));
  return [...placed, ...rest.sort(biggestFirst)];
}

/** One-offs keep their own sections until there are more of them than this. */
const MAX_LONE_SECTIONS = 3;

/**
 * The `materialOrder` to save after some sections were moved. `moved` are the
 * sections on screen in their new order; ones on other pages keep their places.
 * Materials that were placed before but have run out stay in the queue, behind
 * the ones on the shelf, for when they're bought again.
 */
export function toMaterialOrder(
  sections: MaterialSection[],
  moved: MaterialType[],
  previousOrder: MaterialType[],
): MaterialType[] {
  const queue = [...moved];
  const movable = new Set(moved);
  const order = sections.flatMap(({ key }) => {
    if (key === 'other') return [];
    return [movable.has(key) ? queue.shift()! : key];
  });
  return [...order, ...previousOrder.filter((type) => !order.includes(type))];
}

export interface SectionSpoolsInput {
  /** All spools: they decide the sections, so searching never reshuffles them. */
  spools: Spool[];
  /** The spools that match the current search and filters. */
  visible: Spool[];
  materialOrder: MaterialType[];
  lowStockThresholdG: number;
}

/**
 * Groups the visible spools by material. A material gets its own section when
 * it has several spools or the user has placed it. One-offs do too while there
 * are only a few; beyond that they share "Other materials", always last. Sections with nothing visible are dropped.
 */
export function sectionSpools({
  spools,
  visible,
  materialOrder,
  lowStockThresholdG,
}: SectionSpoolsInput): MaterialSection[] {
  const placed = new Set(materialOrder);
  const materials = orderMaterials(spools, materialOrder);
  const oneOffs = materials.filter(
    ({ materialType, count }) => count === 1 && !placed.has(materialType),
  );
  const shared = new Set(
    oneOffs.length > MAX_LONE_SECTIONS ? oneOffs.map(({ materialType }) => materialType) : [],
  );
  const own = materials.filter(({ materialType }) => !shared.has(materialType));

  const isLow = (spool: Spool) => spool.remainingWeightG < lowStockThresholdG;
  const lowFirst = (a: Spool, b: Spool) =>
    Number(isLow(b)) - Number(isLow(a)) || a.materialName.localeCompare(b.materialName);

  const build = (key: MaterialSection['key'], title: string, members: Spool[]) => ({
    key,
    title,
    count: members.length,
    remainingWeightG: members.reduce((sum, spool) => sum + spool.remainingWeightG, 0),
    spools: [...members].sort(lowFirst),
  });

  return [
    ...own.map(({ materialType }) =>
      build(
        materialType,
        materialType,
        visible.filter((spool) => spool.materialType === materialType),
      ),
    ),
    build(
      'other',
      own.length > 0 ? 'Other materials' : 'All materials',
      visible.filter((spool) => shared.has(spool.materialType)),
    ),
  ].filter((section) => section.count > 0);
}

/** The slice of each section that falls on one page. Counts stay whole-section. */
export function sectionsOnPage(
  sections: MaterialSection[],
  pageStart: number,
  pageSize: number,
): MaterialSection[] {
  let position = 0;
  return sections.flatMap((section) => {
    const from = Math.max(pageStart - position, 0);
    const to = pageStart + pageSize - position;
    position += section.spools.length;
    const spools = to > 0 ? section.spools.slice(from, to) : [];
    return spools.length > 0 ? [{ ...section, spools }] : [];
  });
}
