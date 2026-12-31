/**
 * Checking what a request sent. A service describes each input once, as a Zod
 * schema. A handler lists what every route takes (`inputReader`), and gets it
 * checked before anything else happens: a 400 lists every bad field, in our
 * own words. Only this package imports Zod.
 */
export * as z from './schema.js';
export { invalidInput, parseInput, type FieldError } from './check.js';
export { amount, color, currency, identifier, isDistinct, isIdentifier, materialType, moment, positiveAmount, temperature, text } from './fields.js';
export { LIMITS } from './limits.js';
export { inputReader, type RouteInput } from './request.js';
