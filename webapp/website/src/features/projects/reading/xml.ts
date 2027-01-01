import { UnreadableFile } from './types';

export function parseXml(text: string): Document {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new UnreadableFile('This file is damaged.');
  return xml;
}

/** The settings of an object or a piece of it: its own ones only. */
export const ownSettings = (element: Element): Map<string, string> =>
  new Map(
    [...element.children]
      .filter(({ tagName }) => tagName === 'metadata')
      .map((item) => [item.getAttribute('key') ?? '', item.getAttribute('value') ?? '']),
  );
