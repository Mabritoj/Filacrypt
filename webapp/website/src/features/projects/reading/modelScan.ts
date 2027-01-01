import type { Position } from './bedLayout';
import { paintedWith } from './painting';
import { readTags } from './readTags';

export const MODEL = '3D/3dmodel.model';

/** An object on a bed. The same one can be there several times. */
export interface ModelItem {
  id: number;
  isPrinted: boolean;
}

/** What only the model itself says, by the ID of an object in it. */
export interface ModelScan {
  /** The filaments it's painted with. */
  painted: Map<number, Set<number>>;
  /** Names, and the colors a file from outside a slicer gives them. */
  objects: Map<number, ScannedObject>;
  items: ModelItem[];
  /** The ones on a bed that will be printed, and where they stand. */
  printed: Map<number, Position>;
}

interface ScannedObject {
  name?: string;
  colorHex?: string;
  /** What it's made of, and the file inside the 3MF that has the shape when it's not this one. */
  components: { path?: string; id: number }[];
}

/** A path inside the 3MF, which starts at its top. */
export const innerPath = (path: string | undefined) => path?.replace(/^\//, '') || undefined;

const TAGS =
  /<(?:\w+:)?(object|component|item|basematerials|base|colorgroup|color)\s([^>]*)>|(?:mmu_segmentation|paint_color)="([0-9A-Fa-f]+)"/g;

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
  const scan: ModelScan = {
    painted: new Map(),
    objects: new Map(),
    items: [],
    printed: new Map(),
  };
  /** The colors a file lists, by the ID of the list. */
  const palettes = new Map<string, string[]>();
  let palette: string[] = [];
  let painted = new Set<number>();
  let components: ScannedObject['components'] = [];

  function take(text: string) {
    for (const [, tag, rest, code] of text.matchAll(TAGS)) {
      if (code) {
        paintedWith(code).forEach((filament) => painted.add(filament));
        continue;
      }
      const values = attributes(rest);
      if (tag === 'object') {
        painted = new Set();
        components = [];
        const id = Number(values.id);
        scan.painted.set(id, painted);
        scan.objects.set(id, {
          name: values.name,
          colorHex: palettes.get(values.pid)?.[Number(values.pindex ?? 0)],
          components,
        });
      } else if (tag === 'component') {
        components.push({ path: innerPath(values['p:path']), id: Number(values.objectid) });
      } else if (tag === 'item') {
        const isPrinted = values.printable !== '0';
        scan.items.push({ id: Number(values.objectid), isPrinted });
        if (!isPrinted) continue;
        // Three numbers for each axis, and then where it's moved to.
        const [x = 0, y = 0] = values.transform?.trim().split(/\s+/).slice(9).map(Number) ?? [];
        scan.printed.set(Number(values.objectid), { x, y });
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
