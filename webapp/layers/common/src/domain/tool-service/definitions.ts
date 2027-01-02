import { COLOR_FAMILIES, SPOOL_STATUSES } from 'spool-service';
import { MATERIAL_TYPES, MATERIAL_TAGS } from './vocabularies.js';

/**
 * The tools an AI model may call: what each is called, what it does and what
 * it takes. The descriptions are all a model has to choose by. They say nothing
 * about the chat, because other apps may use the same tools. Every one of them
 * only reads.
 */

export const DIAMETERS_MM = [1.75, 2.85, 3];

/** What every tool that looks in one workspace takes. Whether the person may look there is checked on each call. */
const WORKSPACE = {
  workspaceId: {
    type: 'string',
    description: 'The workspace to look in, from list_workspaces. Leave it out for the one they have open.',
  },
};

export const TOOL_DEFINITIONS = [
  {
    name: 'list_workspaces',
    description:
      'The workspaces this person belongs to, which of them they have open, and whether they may look in each. ' +
      'Use this when a question names another workspace, or is about all of them: then call the other tools once for each.',
    input_schema: { type: 'object', additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: 'search_spools',
    description:
      'Search the filament spools in a workspace. All parameters are optional and combine with AND. ' +
      'Call with no parameters to look at every spool. Use this for any question about which spools exist, ' +
      'what colours or materials are on hand, where a spool is, or what is running low. Returns how many ' +
      'there are and their filament together in grams, over all of them, and lists the spools. When there are ' +
      'many, only some are listed, and a note says which.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...WORKSPACE,
        colorFamily: {
          type: 'string',
          enum: [...COLOR_FAMILIES],
          description:
            'Filter by colour name, resolved from each spool\'s hex colour. A spool can be called something else: ' +
            'when this finds nothing, try the colour in nameContains.',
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
          description: "Only spools below the workspace's low-stock threshold.",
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
      properties: { ...WORKSPACE, spoolId: { type: 'string', description: 'The spool id from search_spools.' } },
      required: ['spoolId'],
    },
  },
  {
    name: 'get_workspace_summary',
    description:
      'Totals across one workspace: spool count, total filament remaining in grams, number of ' +
      'distinct brands, how many spools are low, and the count and grams per material type.',
    input_schema: { type: 'object', additionalProperties: false, properties: { ...WORKSPACE }, required: [] },
  },
  {
    name: 'get_spool_history',
    description:
      'What happened to one spool, the latest first: the prints made from it, the times its weight was set by ' +
      'hand, and when it was added. Returns how much prints took from it in total.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: { ...WORKSPACE, spoolId: { type: 'string', description: 'The spool id from search_spools.' } },
      required: ['spoolId'],
    },
  },
  {
    name: 'list_printers',
    description:
      'The printers, and which spool is in each of their slots now. Use this for what is loaded, which slots ' +
      'are empty, or whether the loaded spools are enough.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...WORKSPACE,
        nameContains: { type: 'string', description: 'Part of the name of the printer, when the question is about one.' },
      },
      required: [],
    },
  },
  {
    name: 'list_prints',
    description:
      'Prints, the latest first, and what they used. All parameters are optional and combine with AND. Returns ' +
      'how many there are, how each ended, and the grams they used in total and per material, over all of them. ' +
      'Only the latest are listed one by one. Use this for what was printed, when, on which printer, how much ' +
      'filament prints used in some time, or which prints still need someone to say which spool they used.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...WORKSPACE,
        from: { type: 'string', description: 'The first day, as YYYY-MM-DD, in the time zone of the person.' },
        to: { type: 'string', description: 'The last day, as YYYY-MM-DD. That day counts too.' },
        nameContains: { type: 'string', description: 'Part of the name of what was printed.' },
        printerNameContains: { type: 'string', description: 'Part of the name of the printer.' },
        needsSpoolOnly: { type: 'boolean', description: 'Only prints for which a spool still has to be chosen.' },
      },
      required: [],
    },
  },
  {
    name: 'list_projects',
    description:
      'The projects, changed last first. A project is a set of print files with the spools chosen for them. ' +
      'Returns how much of each is printed, and for each filament the grams still to print and whether the ' +
      'chosen spools are enough.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: { ...WORKSPACE, nameContains: { type: 'string', description: 'Part of the name of the project.' } },
      required: [],
    },
  },
  {
    name: 'get_project',
    description:
      'One project in full: its files and beds with how often each is printed, and for each filament its parts, ' +
      'the grams still to print, the chosen spools with what they have left, and how much is missing. To find ' +
      'a spool for a filament that has none, use search_spools.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      properties: { ...WORKSPACE, projectId: { type: 'string', description: 'The project id from list_projects.' } },
      required: ['projectId'],
    },
  },
];
