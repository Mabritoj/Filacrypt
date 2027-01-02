import { identifier, parseInput, text, z } from 'input-validation';
import { COLOR_FAMILIES, SPOOL_STATUSES } from 'spool-service';
import { DIAMETERS_MM } from './definitions.js';
import { MATERIAL_TAGS, MATERIAL_TYPES } from './vocabularies.js';

/**
 * What a model asked a tool for. Nothing holds it to the tool's schema, so it is
 * checked here. The workspace isn't part of it: ToolService takes that out first.
 */
const reader =
  <Schema extends z.ZodType>(schema: Schema) =>
  (input: unknown): z.output<Schema> =>
    parseInput(schema, input);

/** The workspace it named, if it did. */
export const parseWorkspace = reader(z.strictObject({ workspaceId: identifier().optional() }));

const day = () => z.iso.date({ error: 'must be a day, such as 2026-12-28' });

export const parseSpoolFilters = reader(
  z
    .strictObject({
      colorFamily: z.enum(COLOR_FAMILIES),
      materialType: z.enum(MATERIAL_TYPES),
      tag: z.enum(MATERIAL_TAGS),
      brand: text(80),
      nameContains: text(120),
      diameterMm: z.literal(DIAMETERS_MM),
      storageLocation: text(80),
      status: z.enum(SPOOL_STATUSES),
      lowStockOnly: z.boolean(),
    })
    .partial(),
);
export const parseSpoolId = reader(z.strictObject({ spoolId: identifier() }));
export const parseProjectId = reader(z.strictObject({ projectId: identifier() }));
/** For a list that can be narrowed to what has this in its name. */
export const parseNameFilter = reader(z.strictObject({ nameContains: text(120).optional() }));
export const parsePrintFilters = reader(
  z
    .strictObject({ from: day(), to: day(), nameContains: text(120), printerNameContains: text(120), needsSpoolOnly: z.boolean() })
    .partial(),
);
export type PrintFilters = ReturnType<typeof parsePrintFilters>;
