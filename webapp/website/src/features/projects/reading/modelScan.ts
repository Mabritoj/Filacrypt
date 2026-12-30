import { paintedWith } from './painting';

/** What only the model itself says, by the ID of an object in it. */
export interface ModelScan {
  /** The filaments it's painted with. */
  painted: Map<number, Set<number>>;
  /** Names, and the colors a file from outside a slicer gives them. */
  objects: Map<number, { name?: string; colorHex?: string }>;
  /** The ones on a bed that will be printed. */
  printed: Set<number>;
}

/** How long to work before the page gets a turn. */
const TURN_MS = 30;
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve));

const TAGS =
  /<(?:\w+:)?(object|item|basematerials|base|colorgroup|color)\s([^>]*)>|mmu_segmentation="([0-9A-Fa-f]+)"/g;

function attributes(text: string): Record<string, string> {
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

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let turnEnds = performance.now() + TURN_MS;
  for (;;) {
    const { done, value } = await reader.read();
    text += done ? decoder.decode() : decoder.decode(value, { stream: true });
    // Up to the last whole tag. The rest waits for what follows.
    const whole = done ? text.length : text.lastIndexOf('>') + 1;
    take(text.slice(0, whole));
    if (done) return scan;
    text = text.slice(whole);
    if (performance.now() > turnEnds) {
      await nextTurn();
      turnEnds = performance.now() + TURN_MS;
    }
  }
}
