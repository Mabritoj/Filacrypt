import { LIMITS } from './limits.js';
import * as z from './schema.js';

/** Required text: outer spaces go, and it can't be blank or longer than `max`. */
export const text = (max: number) => z.string().trim().min(1).max(max);

/** An amount from 0 to `max`. */
export const amount = (max: number) => z.number().min(0).max(max);

/** An amount above 0, up to `max`. */
export const positiveAmount = (max: number) => z.number().positive().max(max);

/** A temperature up to `max`. Below zero is fine. */
export const temperature = (max: number) => z.number().min(LIMITS.tempMinC).max(max);

/** An OpenPrintTag material abbreviation, such as PLA or PA612. The website has the full list, and a newer one is fine. */
export const materialType = () => z.string().max(16).regex(/^[A-Z0-9]+$/);

/** A color, such as #cf9161. */
export const color = () => z.string().regex(/^#[0-9a-f]{6}$/i, { error: 'must be a color, such as #cf9161' });

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

/** A currency that exists, by its three-letter code. */
export const currency = () =>
  z.string().refine((value) => CURRENCIES.has(value), { error: 'must be a currency code, such as USD' });

/** A list in which nothing comes twice. */
export const isDistinct = (values: unknown[]): boolean => new Set(values).size === values.length;

/** An ID from a request. IDs become part of table keys, so `#`, spaces and the like are refused. */
export const identifier = () => z.string().min(1).max(100).regex(/^[\w.:-]+$/);

/** Whether `value` could be one of our IDs, for a caller that can't answer with a 400. */
export const isIdentifier = (value: string): boolean => identifier().safeParse(value).success;

const YEAR_MS = 366 * 24 * 60 * 60 * 1000;
const isPlausible = (value: string) => value >= '2000' && Date.parse(value) <= Date.now() + YEAR_MS;

/**
 * A moment from 2000 to a year from now, in ISO 8601 with a time zone. It is
 * normalized to UTC with milliseconds, so moments sort as text.
 */
export const moment = () =>
  z.iso
    .datetime({ offset: true, abort: true })
    .refine(isPlausible, { error: 'must be between the year 2000 and a year from now' })
    .transform((value) => new Date(value).toISOString());
