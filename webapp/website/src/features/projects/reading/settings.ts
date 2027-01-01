import { MATERIAL_TYPES, type MaterialType } from '../../../api/types';
import { areStarterTools, isStarterFilament } from './starterColors';

/** The slicer settings a file carries. */
export class Settings {
  private readonly values = new Map<string, string | string[]>();

  /** From `key = value` lines, with or without a `;` in front. */
  constructor(text: string) {
    for (const [, key, value] of text.matchAll(/^(?:; ?)?([\w [\]]+?) ?= ?(.*?)\r?$/gm)) {
      if (!this.values.has(key)) this.values.set(key, value);
    }
  }

  /** From JSON, where a value is a text, or a list of them. */
  static fromJson(text: string): Settings {
    const settings = new Settings('');
    for (const [key, value] of Object.entries(JSON.parse(text) as Record<string, unknown>)) {
      settings.values.set(key, Array.isArray(value) ? value.map(String) : String(value));
    }
    return settings;
  }

  get(key: string): string | undefined {
    const value = this.values.get(key);
    return Array.isArray(value) ? value[0] : value;
  }

  number(key: string): number {
    return Number(this.get(key)) || 0;
  }

  /** One value per filament. */
  list(key: string, separator: ';' | ',' = ';'): string[] {
    const value = this.values.get(key);
    if (Array.isArray(value)) return value;
    return value ? value.split(separator).map((item) => item.trim().replace(/^"(.*)"$/, '$1')) : [];
  }
}

/** Names a slicer uses that are ours under another one. */
const SAME_MATERIAL: Record<string, MaterialType> = { FLEX: 'TPU' };

/** What Bambu Studio adds for a fiber, a foam or another kind of the same material. */
const KIND = /-(CF\d*|GF\d*|AERO|AMS|HF)$/;

/** The material, when there's no doubt which one is meant: `PA` or `NYLON` could be any nylon. */
export function materialOf(name: string | undefined): MaterialType | undefined {
  const wanted = name?.toUpperCase().replace(KIND, '') ?? '';
  return SAME_MATERIAL[wanted] ?? MATERIAL_TYPES.find((material) => material === wanted);
}

/** `#rrggbb` from `#RRGGBB` or `#RRGGBBAA`. A filament that is all clear has no color to match. */
export const colorOf = (value: string | undefined): string | undefined =>
  /^#[0-9a-f]{6}(?!00$)/i.exec(value ?? '')?.[0].toLowerCase();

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
