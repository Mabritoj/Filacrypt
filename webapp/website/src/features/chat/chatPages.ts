import { matchPath } from 'react-router-dom';

/** What the person has open, for what "this spool" means. Mirrors the backend's `viewing`. */
export interface Viewing {
  kind: 'spool' | 'project';
  id: string;
}

interface ChatPage {
  path: string;
  kind?: Viewing['kind'];
  /** What someone may want to ask there. They have to fit on one line of a phone. */
  questions: string[];
}

const ANYWHERE = [
  'What black filament do I have?',
  'Am I running low on anything?',
  'What did I print this week?',
];

const PAGES: ChatPage[] = [
  {
    path: '/inventory/:id',
    kind: 'spool',
    questions: [
      'What did I print with this spool?',
      'What temperatures does it need?',
      'Do I have another spool like this?',
    ],
  },
  {
    path: '/printers',
    questions: [
      'What is loaded in my printers?',
      'What did I print this week?',
      'Which prints still need a spool?',
    ],
  },
  {
    path: '/projects/:id',
    kind: 'project',
    questions: [
      'What does this project still need?',
      'Which of my spools would suit it?',
      'How much of it is printed?',
    ],
  },
  {
    path: '/projects',
    questions: [
      'What do my projects still need?',
      'Which projects can I print now?',
      'Which project did I change last?',
    ],
  },
];

/** What the assistant offers on a page, and what it has to know about it. */
export function chatPage(pathname: string): { questions: string[]; viewing?: Viewing } {
  for (const { path, kind, questions } of PAGES) {
    const match = matchPath(path, pathname);
    if (!match) continue;
    const id = match.params.id;
    return { questions, ...(kind && id && { viewing: { kind, id } }) };
  }
  return { questions: ANYWHERE };
}
