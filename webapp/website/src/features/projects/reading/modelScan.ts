import { paintedWith } from './painting';
import { readTags } from './readTags';

/** What only the model itself says, by the ID of an object in it. */
export interface ModelScan {
  /** The filaments it's painted with. */
  painted: Map<number, Set<number>>;
  /** Names, and the colors a file from outside a slicer gives them. */
  objects: Map<number, { name?: string; colorHex?: string }>;
  /** The ones on a bed that will be printed. */
  printed: Set<number>;
}

const TAGS =
  /<(?:\w+:)?(object|item|basematerials|base|colorgroup|color)\s([^>]*)>|mmu_segmentation="([0-9A-Fa-f]+)"/g;

export function attributes(text: string): Record<string, string> {
  const unescape = (value: string) =>
    value.replace(
      /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi,
      (_, decimal?: string, hex?: string, name = 'amp') =>
        decimal || hex
          ? String.fromCodePoint(Math.min(decimal ? Number(decimal) : parseInt(hex!, 16), 0x10ffff))
          : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase() as 'amp']!,
    );
  return Object.fromEntries(
    [...text.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, key, value]) => [key, unescape(value)]),
  );
}

/**
 * Reads the model without holding it: the shapes can be hundreds of megabytes,
 * and only a few lines of it matter here. The page stays usable meanwhile.
 */
export async function scanModel(stream: ReadableStream<Uint8Array>): Promise<ModelScan> {
  const scan: ModelScan = { painted: new Map(), objects: new Map(), printed: new Set() };
  /** The colors a file lists, by the ID of the list. */
  const palettes = new Map<string, string[]>();
  let palette: string[] = [];
  let painted = new Set<number>();

  function take(text: string) {
    for (const [, tag, rest, code] of text.matchAll(TAGS)) {
      if (code) {
        paintedWith(code).forEach((filament) => painted.add(filament));
        continue;
      }
      const values = attributes(rest);
      if (tag === 'object') {
        painted = new Set();
        const id = Number(values.id);
        scan.painted.set(id, painted);
        scan.objects.set(id, {
          name: values.name,
          colorHex: palettes.get(values.pid)?.[Number(values.pindex ?? 0)],
        });
      } else if (tag === 'item') {
        if (values.printable !== '0') scan.printed.add(Number(values.objectid));
      } else if (tag === 'basematerials' || tag === 'colorgroup') {
        palette = [];
        palettes.set(values.id, palette);
      } else {
        palette.push(values.displaycolor ?? values.color);
      }
    }
  }

  await readTags(stream, take);
  return scan;
}
