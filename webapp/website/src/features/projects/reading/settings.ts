import { MATERIAL_TYPES, type MaterialType } from '../../../api/types';
import { areStarterTools, isStarterFilament } from './starterColors';

/** The slicer settings a file carries, as `key = value` lines, with or without a `;` in front. */
export class Settings {
  private readonly values = new Map<string, string>();

  constructor(text: string) {
    for (const [, key, value] of text.matchAll(/^(?:; ?)?([\w [\]]+?) ?= ?(.*?)\r?$/gm)) {
      if (!this.values.has(key)) this.values.set(key, value);
    }
  }

  get(key: string): string | undefined {
    return this.values.get(key);
  }

  number(key: string): number {
    return Number(this.get(key)) || 0;
  }

  /** One value per filament. */
  list(key: string, separator: ';' | ',' = ';'): string[] {
    const value = this.get(key);
    return value ? value.split(separator).map((item) => item.trim().replace(/^"(.*)"$/, '$1')) : [];
  }
}

/** Names a slicer uses that are ours under another one. */
const SAME_MATERIAL: Record<string, MaterialType> = { FLEX: 'TPU' };

/** The material, when there's no doubt which one is meant: `PA` or `NYLON` could be any nylon. */
export function materialOf(name: string | undefined): MaterialType | undefined {
  const wanted = name?.toUpperCase() ?? '';
  return SAME_MATERIAL[wanted] ?? MATERIAL_TYPES.find((material) => material === wanted);
}

/** `#rrggbb` from `#RRGGBB` or `#RRGGBBAA`. */
export const colorOf = (value: string | undefined): string | undefined =>
  /^#[0-9a-f]{6}/i.exec(value ?? '')?.[0].toLowerCase();

/** What the settings say about the filament at `index`. A color set for a tool is the one the slicer shows. */
export function describeFilament(settings: Settings, index: number) {
  const toolColors = settings.list('extruder_colour').map(colorOf);
  const toolColor = toolColors[index - 1];
  const colorHex = toolColor ?? colorOf(settings.list('filament_colour')[index - 1]);
  const isStarterColor = toolColor ? areStarterTools(toolColors) : isStarterFilament(colorHex);
  return {
    colorHex,
    materialType: materialOf(settings.list('filament_type')[index - 1]),
    ...(isStarterColor && { isStarterColor }),
  };
}
