import type { Project, Spool } from '../../api/types';
import { allocate, type AllocatedNeed, type NeedStatus } from './allocate';
import { filamentName, filamentNeeds, type FilamentNeed } from './needs';

/** "1 file", "2 files" */
export const countOf = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** A project's filaments, with what the chosen spools have for them. */
export const readNeeds = (project: Project, spools: Spool[]): AllocatedNeed[] =>
  allocate(filamentNeeds(project), spools);

/** A filament that nothing has to be done for any more. */
export const isSettled = (status: NeedStatus) => status !== 'open' && status !== 'short';

/** "3 files, 4 filaments, 2 ready" */
export function projectSummary(project: Project, needs: AllocatedNeed[]): string {
  if (project.files.length === 0) return 'No files yet';
  const ready = needs.filter(({ status }) => isSettled(status)).length;
  return [
    countOf(project.files.length, 'file'),
    countOf(needs.length, 'filament'),
    needs.every(({ status }) => status === 'printed') ? 'printed' : `${ready} ready`,
  ].join(', ');
}

/** The name in the middle of a sentence: "black PLA". */
export function filamentInText(need: Pick<FilamentNeed, 'colorHex' | 'materialType'>): string {
  const name = filamentName(need);
  return need.colorHex || !need.materialType ? name[0].toLowerCase() + name.slice(1) : name;
}

/** Names with how often each comes, "a.bgcode, b.bgcode ×2", in the order they come. */
export function countNames(names: string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ');
}

/** "a", "a and b", "a, b and c" */
export const listNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export const isColor = (text: string) => /^#[0-9a-f]{6}$/i.test(text);

/** What a filament is for. Models that were split up often have parts with only a number. */
export function partsText(parts: string[]): string {
  if (!parts.every((part) => /^\d+$/.test(part))) return parts.join(', ');
  const numbers = [...parts].sort((a, b) => Number(a) - Number(b));
  return `${parts.length === 1 ? 'Part' : 'Parts'} ${numbers.join(', ')}`;
}
