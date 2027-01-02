import { identifier, invalidInput, parseInput, z } from 'input-validation';

/** The most it can name one by one. Writing out more takes it too long: that is what `allFound` is for. */
const MOST_NAMED = 30;

const idList = (description: string) => ({ type: 'array', items: { type: 'string' }, maxItems: MOST_NAMED, description });

/**
 * The one tool that is the chat's own: it looks nothing up, but chooses which
 * spools and projects the page shows as cards under the answer. Without it
 * there are none.
 */
export const SHOW_CARDS = {
  name: 'show_cards',
  description:
    'Shows spools or projects as cards under your answer. A card opens its page. That of a spool has its name, ' +
    'color and what is left; that of a project its name, picture and how many of its filaments are ready. Use it ' +
    'when the person asks to see or find them, or when your answer is about particular ones. Do not use it when ' +
    'the answer is a number, a total or a yes or no. Write your answer first, then call this in the same turn. It ' +
    'can only show what a tool found for this question in the open workspace.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      spoolIds: idList('The spools your answer is about, the most important first.'),
      projectIds: idList('The projects your answer is about, the most important first.'),
      allFound: {
        type: 'string',
        enum: ['spools', 'projects'],
        description: 'Instead of IDs: everything of this kind that the tools found for this question. Use it for a long list, after a search for exactly those.',
      },
    },
    required: [],
  },
};

const ids = z.array(identifier()).max(MOST_NAMED).optional();
const inputSchema = z.strictObject({ spoolIds: ids, projectIds: ids, allFound: z.enum(['spools', 'projects']).optional() });

/** What there is to show: the IDs of what tools really found in the open workspace. */
export interface Found {
  spools: ReadonlySet<string>;
  projects: ReadonlySet<string>;
}

/** The cards to show, each of them one of `found`. A 400 when there is none. */
export function chooseCards(input: unknown, found: Found): { spools: string[]; projects: string[] } {
  const { spoolIds = [], projectIds = [], allFound } = parseInput(inputSchema, input);
  const pick = (kind: keyof Found, named: string[]) =>
    allFound === kind ? [...found[kind]] : [...new Set(named)].filter((id) => found[kind].has(id));
  const cards = { spools: pick('spools', spoolIds), projects: pick('projects', projectIds) };
  if (cards.spools.length + cards.projects.length === 0) {
    throw invalidInput([{ field: '', message: 'There is nothing to show: no tool found these in the open workspace for this question.' }]);
  }
  return cards;
}
