import { COLOR_FAMILIES, SPOOL_STATUSES } from 'spool-service';
import { MATERIAL_TYPES, MATERIAL_TAGS } from './vocabularies.js';

/**
 * The inventory tools the assistant may call, and how often it may call them.
 * Pure data: handleChat runs each tool, and assistant-service owns the model,
 * prompt and token limit.
 */

export const MAX_TOOL_ITERATIONS = 5;

export const DIAMETERS_MM = [1.75, 2.85, 3];

/**
 * No schema accepts a workspaceId: the workspace always comes from the
 * membership-checked request, never from the model.
 */
export const TOOL_DEFINITIONS = [
  {
    name: 'search_spools',
    description:
      'Search the filament spools in this workspace. All parameters are optional and combine with AND. ' +
      'Call with no parameters to list every spool. Use this for any question about which spools exist, ' +
      'what colours or materials are on hand, or what is running low.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        colorFamily: {
          type: 'string',
          enum: [...COLOR_FAMILIES],
          description: 'Filter by colour name, resolved from each spool\'s hex colour.',
        },
        materialType: {
          type: 'string',
          enum: [...MATERIAL_TYPES],
          description: 'Filament material, e.g. PLA or PETG.',
        },
        tag: {
          type: 'string',
          enum: [...MATERIAL_TAGS],
          description:
            'Filament property tag, e.g. silk, matte, glow_in_the_dark, contains_carbon_fiber, water_soluble.',
        },
        brand: { type: 'string', description: 'Brand name; matched case-insensitively.' },
        nameContains: {
          type: 'string',
          description: 'Substring of the product name, e.g. "Galaxy". Matched case-insensitively.',
        },
        diameterMm: { type: 'number', enum: [...DIAMETERS_MM], description: 'Filament diameter.' },
        storageLocation: {
          type: 'string',
          description: 'Where the spool is stored, e.g. "Shelf A". Matched case-insensitively.',
        },
        status: { type: 'string', enum: [...SPOOL_STATUSES] },
        lowStockOnly: {
          type: 'boolean',
          description: "Only spools below this workspace's low-stock threshold.",
        },
      },
      required: [],
    },
  },
  {
    name: 'get_spool_details',
    description:
      'Get every field for one spool, including nozzle, bed and chamber temperatures, drying profile, ' +
      'purchase information and NFC tag state. Use this after search_spools when the question needs ' +
      'print settings or other detail.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: { spoolId: { type: 'string', description: 'The spool id from search_spools.' } },
      required: ['spoolId'],
    },
  },
  {
    name: 'get_workspace_summary',
    description:
      'Totals across the whole workspace: spool count, total filament remaining in grams, number of ' +
      'distinct brands, how many spools are low, and a count per material type.',
    input_schema: { type: 'object', additionalProperties: false, properties: {}, required: [] },
  },
];
