import { bedsOfPlates, isBambu, matchParts, platesOf, readBambuProject } from '../reading/bambu';
import { bedFinder } from '../reading/bedLayout';
import { attributes, innerPath, MODEL, scanModel } from '../reading/modelScan';
import { cutPainted } from '../reading/painting';
import { readTags } from '../reading/readTags';
import { Settings } from '../reading/settings';
import { defaultFilaments, OBJECTS, plainIndexes, SETTINGS, withOwn } from '../reading/threeMf';
import { UnreadableFile } from '../reading/types';
import { ownSettings, parseXml } from '../reading/xml';
import { openZip, type ZipFile } from '../reading/zip';
import { boundsOf, closeGaps, IDENTITY, multiply, type Bounds, type Matrix } from './geometry';

/** The triangles of one shape, sorted by the filament they're printed with. */
export interface Mesh {
  /** x, y and z of each corner, in mm. */
  positions: Float32Array<ArrayBuffer>;
  /** Three corners for each triangle. */
  corners: Uint32Array<ArrayBuffer>;
  groups: { filament: number; start: number; count: number }[];
}

/** A shape where it stands. The same one can stand in several places. */
export interface Placed {
  mesh: Mesh;
  matrix: Matrix;
  /** The bed it's on, from 1, when the file says. */
  bed?: number;
}

export interface Shapes {
  placed: Placed[];
  bounds: Bounds;
  triangleCount: number;
}

/** The beds that have something on them. */
export const bedsOf = ({ placed }: Shapes): Set<number> =>
  new Set(placed.flatMap(({ bed }) => bed ?? []));

/** Pieces that change how others are printed, and aren't seen themselves. */
const NOT_SEEN = ['NegativeVolume', 'SupportEnforcer', 'SupportBlocker', 'ParameterModifier'];
/** For a triangle that isn't seen, or that was cut up into others. */
const NONE = 255;

/**
 * Triangles and corners in one file together. The largest file that can be
 * stored has fewer, but a small one can unpack into any number of them.
 */
const MAX_IN_FILE = 30_000_000;
/**
 * The same for what stands on the beds, where a shape counts each time it's
 * used: a part can be made of eight parts, which are made of eight parts, and so on.
 */
const MAX_PLACED = 100_000_000;
/** What one part counts for, whatever its size. */
const PER_PART = 1000;
const tooMuch = () => new UnreadableFile('This model has too much detail to show in 3D.');

const TAGS =
  /<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"|<triangle\s+v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"(?:[^>]*?(?:mmu_segmentation|paint_color)="([0-9A-Fa-f]+)")?|<(?:\w+:)?(object|component|item)\s([^>]*)>/g;

type Numbers = Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>;

/** Numbers that are added one after the other, without knowing how many there will be. */
class List<T extends Numbers> {
  length = 0;

  constructor(private items: T) {}

  add(value: number) {
    if (this.length === this.items.length) {
      const Kind = this.items.constructor as new (length: number) => T;
      const larger = new Kind(this.items.length * 2);
      larger.set(this.items);
      this.items = larger;
    }
    this.items[this.length++] = value;
  }

  at(index: number): number {
    return this.items[index] ?? 0;
  }

  done(): T {
    return this.items.subarray(0, this.length) as T;
  }
}

/** An object as the model lists it: a shape of its own, or others put together. */
interface RawObject {
  positions: List<Float32Array<ArrayBuffer>>;
  corners: List<Uint32Array<ArrayBuffer>>;
  /** What each triangle is painted with; 0 for the part's own. */
  paint: List<Uint8Array<ArrayBuffer>>;
  /** What painted triangles were cut up into, and which triangle each one was part of. */
  pieces: {
    corners: List<Uint32Array<ArrayBuffer>>;
    paint: List<Uint8Array<ArrayBuffer>>;
    of: List<Uint32Array<ArrayBuffer>>;
  };
  components: Component[];
}

interface Component {
  /** The file inside the 3MF that has it, when it's not the main one. */
  path?: string;
  id: number;
  matrix: Matrix;
}

interface Item {
  id: number;
  matrix: Matrix;
  isPrinted: boolean;
}

/** Which filament each triangle of a shape has, before it's painted. */
interface Look {
  /** The same for shapes that look the same. */
  key: string;
  filaments(count: number): Uint8Array;
}

/** How each slicer says what a shape is printed with, and what is printed at all. */
interface Looks {
  isPrinted(item: Item, place: number): boolean;
  bedOf(item: Item, place: number): number | undefined;
  ofItem(id: number): Look;
  /** Of everything an object is made of, when that isn't how the whole looks. */
  ofComponents?(id: number, components: Component[]): Look[] | undefined;
}

const newObject = (): RawObject => ({
  positions: new List(new Float32Array(1 << 12)),
  corners: new List(new Uint32Array(1 << 12)),
  paint: new List(new Uint8Array(1 << 10)),
  pieces: {
    corners: new List(new Uint32Array(1 << 4)),
    paint: new List(new Uint8Array(1 << 4)),
    of: new List(new Uint32Array(1 << 4)),
  },
  components: [],
});

/** 12 numbers: three for each axis, then where it's moved to. */
const matrixOf = (text: string | undefined): Matrix => {
  const values = text?.trim().split(/\s+/).map(Number) ?? [];
  return values.length === 12 && values.every(Number.isFinite) ? values : IDENTITY;
};

const keyOf = ({ path, id }: { path?: string; id: number }) => `${path ?? ''} ${id}`;

/** Reads what a 3MF looks like: every shape that will be printed, and the filament of each triangle. */
export async function readShapes(file: Blob, signal?: AbortSignal): Promise<Shapes> {
  const zip = await openZip(file);
  const reader = new ObjectReader(signal);
  const model = await zip.stream(MODEL);
  if (!model) throw new UnreadableFile("There's no model in this file.");
  await reader.read(model);
  const looks = await readLooks(zip, reader.items);
  const printed = reader.items.flatMap((item, i) =>
    looks.isPrinted(item, i) ? [{ ...item, bed: looks.bedOf(item, i) }] : [],
  );
  // Shapes can be in files of their own.
  const paths = new Set(
    printed.flatMap(({ id }) => (reader.get({ id })?.components ?? []).map(({ path }) => path)),
  );
  for (const path of paths) {
    const shapes = path && (await zip.stream(path));
    if (shapes) await reader.read(shapes, path);
  }

  const meshes = new Map<string, Mesh>();
  const placed: Placed[] = [];
  let left = MAX_PLACED;
  /** `depth` stops a file whose objects contain each other. */
  function place(part: Component, look: Look, bed: number | undefined, depth = 0) {
    const raw = reader.get(part);
    if (!raw || depth > 8) return;
    left -= PER_PART + (raw.corners.length + raw.positions.length) / 3;
    if (left < 0) throw tooMuch();
    if (raw.corners.length > 0) {
      const key = `${keyOf(part)} ${look.key}`;
      let mesh = meshes.get(key);
      if (!mesh) {
        mesh = toMesh(raw, look.filaments(raw.corners.length / 3));
        meshes.set(key, mesh);
      }
      if (mesh.groups.length > 0) placed.push({ mesh, matrix: part.matrix, bed });
    }
    // IDs of the slicer are those in the main file.
    const own = part.path ? undefined : looks.ofComponents?.(part.id, raw.components);
    raw.components.forEach((component, i) => {
      const matrix = multiply(part.matrix, component.matrix);
      place({ ...component, matrix }, own?.[i] ?? look, bed, depth + 1);
    });
  }
  for (const { id, matrix, bed } of printed) place({ id, matrix }, looks.ofItem(id), bed);
  if (placed.length === 0) throw new UnreadableFile('There’s nothing to print in this file.');

  const close = closeGaps(placed);
  return {
    placed: close,
    bounds: boundsOf(close),
    triangleCount: close.reduce(
      (total, { mesh }) => mesh.groups.reduce((sum, { count }) => sum + count, total),
      0,
    ),
  };
}

/** Collects the objects of a 3MF, from each file in it that has some. */
class ObjectReader {
  readonly items: Item[] = [];
  private readonly objects = new Map<string, RawObject>();
  private left = MAX_IN_FILE;

  constructor(private readonly signal?: AbortSignal) {}

  get(object: { path?: string; id: number }): RawObject | undefined {
    return this.objects.get(keyOf(object));
  }

  async read(model: ReadableStream<Uint8Array>, path?: string) {
    let current: RawObject | undefined;
    await readTags(
      model,
      (text) => {
        for (const match of text.matchAll(TAGS)) {
          const [, x, y, z, a, b, c, paint, tag, rest] = match;
          // A painted triangle has at most one piece for each letter of its code.
          this.left -= tag ? PER_PART : 1 + (paint?.length ?? 0);
          if (this.left < 0) throw tooMuch();
          if (x !== undefined) {
            current?.positions.add(Number(x));
            current?.positions.add(Number(y));
            current?.positions.add(Number(z));
          } else if (a !== undefined) {
            current?.corners.add(Number(a));
            current?.corners.add(Number(b));
            current?.corners.add(Number(c));
            if (current && paint) addPainted(current, paint, [Number(a), Number(b), Number(c)]);
            else current?.paint.add(0);
          } else {
            const values = attributes(rest);
            if (tag === 'object') {
              current = newObject();
              this.objects.set(keyOf({ path, id: Number(values.id) }), current);
              continue;
            }
            const one = { id: Number(values.objectid), matrix: matrixOf(values.transform) };
            if (tag === 'component') {
              current?.components.push({ ...one, path: innerPath(values['p:path']) ?? path });
            } else if (!path) {
              this.items.push({ ...one, isPrinted: values.printable !== '0' });
            }
          }
        }
      },
      this.signal,
    );
  }
}

const oneFilament = (filament: number): Look => ({
  key: `${filament}`,
  filaments: (count) => new Uint8Array(count).fill(filament),
});

async function readLooks(zip: ZipFile, items: Item[]): Promise<Looks> {
  if (isBambu(zip)) {
    const project = await readBambuProject(zip);
    const plates = platesOf(project, items);
    const beds = bedsOfPlates(plates);
    return {
      isPrinted: (_item, place) => plates[place] !== undefined,
      bedOf: (_item, place) => beds.get(plates[place]?.id ?? NaN),
      ofItem: (id) => oneFilament(project.objects.get(id)?.filaments[0] ?? 1),
      ofComponents(id, components) {
        const object = project.objects.get(id);
        if (!object) return undefined;
        const ids = components.map((component) => component.id);
        return matchParts(object.parts, ids).map((part) => {
          if (part && !part.isSeen) return oneFilament(NONE);
          return oneFilament((part ?? object).filaments[0]);
        });
      },
    };
  }
  const [settingsText, objectsText] = await Promise.all([zip.text(SETTINGS), zip.text(OBJECTS)]);
  const settings = new Settings(settingsText ?? '');
  const bedAt = bedFinder(settings);
  const standing: Pick<Looks, 'isPrinted' | 'bedOf'> = {
    isPrinted: ({ isPrinted }) => isPrinted,
    bedOf: ({ matrix }) => bedAt({ x: matrix[9], y: matrix[10] }),
  };
  if (!objectsText) {
    const indexes = plainIndexes(await scanModel((await zip.stream(MODEL))!));
    // The color is that of the whole, not of what it's made of.
    return { ...standing, ofItem: (id) => oneFilament(indexes.get(id) ?? 1) };
  }
  const pieces = readPieces(settings, parseXml(objectsText));
  const ofItem = (id: number): Look => ({
    key: `of ${id}`,
    filaments: (count) => fill(count, pieces.get(id)),
  });
  return {
    ...standing,
    ofItem,
    ofComponents: (_id, components) => components.map(({ id }) => ofItem(id)),
  };
}

function addPainted(
  { positions, paint, pieces }: RawObject,
  code: string,
  triangle: [number, number, number],
) {
  if (code.length === 1) {
    paint.add(parseInt(code, 16) >> 2);
    return;
  }
  const index = paint.length;
  paint.add(NONE);
  const between = (a: number, b: number) => {
    for (let axis = 0; axis < 3; axis++) {
      positions.add((positions.at(a * 3 + axis) + positions.at(b * 3 + axis)) / 2);
    }
    return positions.length / 3 - 1;
  };
  cutPainted(code, triangle, between, (corners, filament) => {
    corners.forEach((corner) => pieces.corners.add(corner));
    pieces.paint.add(filament);
    pieces.of.add(index);
  });
}

interface Piece {
  first: number;
  last: number;
  filament: number;
}

/** Which triangles of each object belong to which piece, and the filament around it: the one that's seen. */
function readPieces(settings: Settings, objects: Document): Map<number, Piece[]> {
  const defaults = defaultFilaments(settings);
  return new Map(
    [...objects.querySelectorAll('config > object')].map((object) => {
      const forObject = withOwn(defaults, ownSettings(object));
      const pieces = [...object.querySelectorAll(':scope > volume')].map((volume) => {
        const own = ownSettings(volume);
        const isSeen = !NOT_SEEN.includes(own.get('volume_type') ?? '');
        return {
          first: Number(volume.getAttribute('firstid')),
          last: Number(volume.getAttribute('lastid')),
          filament: isSeen ? withOwn(forObject, own)[0] : NONE,
        };
      });
      const whole = { first: 0, last: Infinity, filament: forObject[0] };
      return [Number(object.getAttribute('id')), [whole, ...pieces]];
    }),
  );
}

function fill(count: number, pieces: Piece[] = []): Uint8Array {
  const filaments = new Uint8Array(count).fill(1);
  for (const { first, last, filament } of pieces) filaments.fill(filament, first, last + 1);
  return filaments;
}

/** Puts triangles of the same filament together, so each filament is drawn in one go. */
function toMesh({ positions, corners, paint, pieces }: RawObject, own: Uint8Array): Mesh {
  const vertexCount = positions.length / 3;
  const all = joined(corners.done(), pieces.corners.done());
  const painted = joined(paint.done(), pieces.paint.done());
  const filaments = joined(
    own,
    pieces.of.done().map((index) => own[index]),
  );

  const counts = new Uint32Array(256);
  for (let i = 0; i < filaments.length; i++) {
    const isThere =
      all[i * 3] < vertexCount && all[i * 3 + 1] < vertexCount && all[i * 3 + 2] < vertexCount;
    if (!isThere) filaments[i] = NONE;
    else if (painted[i] > 0 && filaments[i] !== NONE) filaments[i] = painted[i];
    counts[filaments[i]]++;
  }

  const groups: Mesh['groups'] = [];
  const next = new Uint32Array(256);
  let start = 0;
  counts.forEach((count, filament) => {
    if (count === 0 || filament === NONE) return;
    groups.push({ filament, start, count });
    next[filament] = start;
    start += count;
  });
  const sorted = new Uint32Array(start * 3);
  for (let i = 0; i < filaments.length; i++) {
    if (filaments[i] === NONE) continue;
    const to = next[filaments[i]]++ * 3;
    sorted[to] = all[i * 3];
    sorted[to + 1] = all[i * 3 + 1];
    sorted[to + 2] = all[i * 3 + 2];
  }
  return { ...onlyUsed(positions.done(), sorted), groups };
}

/** Leaves out corners of what isn't seen, such as a support blocker: it would count for the size of the model. */
function onlyUsed(all: Float32Array<ArrayBuffer>, corners: Uint32Array<ArrayBuffer>) {
  /** Where each corner goes, from 1. */
  const places = new Uint32Array(all.length / 3);
  let count = 0;
  for (const corner of corners) places[corner] ||= ++count;
  if (count === places.length) return { positions: all.slice(), corners };

  const positions = new Float32Array(count * 3);
  places.forEach((place, corner) => {
    if (place > 0) positions.set(all.subarray(corner * 3, corner * 3 + 3), (place - 1) * 3);
  });
  return { positions, corners: corners.map((corner) => places[corner] - 1) };
}

function joined<T extends Uint8Array | Uint32Array>(first: T, second: ArrayLike<number>): T {
  if (second.length === 0) return first;
  const Kind = first.constructor as new (length: number) => T;
  const both = new Kind(first.length + second.length);
  both.set(first);
  both.set(second, first.length);
  return both;
}
