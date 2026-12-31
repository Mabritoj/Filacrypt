/**
 * What the agents send each other besides text. Every one of these travels as a
 * data part, and the side that receives it checks it again: the other side is a
 * separate program, whoever wrote it.
 */
import { z } from 'zod';
import type { Spool as FilacryptSpool } from 'spool-service';

const text = (max: number) => z.string().max(max);
const grams = z.number().min(0).max(25_000);
const temperature = z.number().min(-50).max(500).optional();

/** The part of a Filacrypt spool a print depends on. Anything else a caller sends is dropped here. */
export const spoolSchema = z.object({
  id: text(64).min(1),
  brand: text(80),
  materialType: text(64),
  materialName: text(120),
  colorHex: text(7).optional(),
  remainingWeightG: grams,
  status: z.enum(['in_use', 'stored', 'empty', 'archived']),
  minNozzleTempC: temperature,
  maxNozzleTempC: temperature,
  minBedTempC: temperature,
  maxBedTempC: temperature,
  dryingTempC: temperature,
  dryingTimeMin: z.number().min(0).max(10_080).optional(),
  storageLocation: text(80).optional(),
  loadedInPrinterId: text(64).optional(),
  loadedInSlot: z.number().int().min(0).max(64).optional(),
});
export type Spool = z.infer<typeof spoolSchema>;

/** Fails to compile when a Filacrypt spool stops being something the agents accept. */
export const fromFilacrypt = (spool: FilacryptSpool): Spool => spoolSchema.parse(spool satisfies Spool);

/** What the caller owns. Whoever asks sends it: the agents can't read Filacrypt's database. */
export const spoolListSchema = z.object({ spools: z.array(spoolSchema).max(2_000) });
export type SpoolList = z.infer<typeof spoolListSchema>;

/** The filament agent's answer. */
export const SPOOL_CHOICE = 'spool-choice';
export const spoolChoiceSchema = z.object({
  found: z.boolean(),
  /** What the print uses, and that plus the safety margin. */
  neededG: grams,
  requiredG: z.number().min(0),
  spool: spoolSchema.optional(),
  reason: text(1_000),
});
export type SpoolChoice = z.infer<typeof spoolChoiceSchema>;

/** The printdesk agent's answer. */
export const PRINT_PLAN = 'print-plan';
export const printPlanSchema = z.object({
  verdict: z.enum(['ready', 'ready_with_warnings', 'blocked']),
  summary: text(1_000),
  warnings: z.array(text(300)).max(10),
  choice: spoolChoiceSchema.optional(),
});
export type PrintPlan = z.infer<typeof printPlanSchema>;
