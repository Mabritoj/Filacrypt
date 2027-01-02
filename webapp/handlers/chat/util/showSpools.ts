import { identifier, invalidInput, parseInput, z } from 'input-validation';

/** The most spools it can name one by one. Writing out more takes it too long: that is what `allFound` is for. */
const MOST_NAMED = 30;

/**
 * The one tool that is the chat's own: it looks nothing up, but chooses which
 * spools the page shows as cards under the answer. Without it there are none.
 */
export const SHOW_SPOOLS = {
  name: 'show_spools',
  description:
    'Shows spools as cards under your answer. A card has the name, the color and what is left, and opens the ' +
    'page of the spool. Use it when the person asks to see or find spools, or when your answer is about particular ' +
    'ones. Do not use it when the answer is a number, a total or a yes or no. Write your answer first, then call ' +
    'this in the same turn. It can only show spools of the open workspace that a tool found for this question.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      spoolIds: { type: 'array', items: { type: 'string' }, maxItems: MOST_NAMED, description: 'The spools your answer is about, the most important first.' },
      allFound: {
        type: 'boolean',
        description: 'Instead of spoolIds: true for every spool the tools found for this question. Use it for a long list, after a search for exactly those.',
      },
    },
    required: [],
  },
};

const inputSchema = z.strictObject({
  spoolIds: z.array(identifier()).max(MOST_NAMED).optional(),
  allFound: z.boolean().optional(),
});

/**
 * The spools to show: only ones in `found`, which a tool really found in the
 * open workspace. A 400 when there is none.
 */
export function chooseCards(input: unknown, found: ReadonlySet<string>): string[] {
  const { spoolIds = [], allFound } = parseInput(inputSchema, input);
  const cards = allFound ? [...found] : [...new Set(spoolIds)].filter((id) => found.has(id));
  if (cards.length === 0) {
    throw invalidInput([{ field: 'spoolIds', message: 'has no spool of the open workspace that a tool found for this question' }]);
  }
  return cards;
}
