import { attributes, scanModel } from '../reading/modelScan';
import { cutPainted } from '../reading/painting';
import { readTags } from '../reading/readTags';
import { Settings } from '../reading/settings';
import {
  defaultFilaments,
  MODEL,
  OBJECTS,
  ownSettings,
  parseXml,
  plainIndexes,
  SETTINGS,
  withOwn,
} from '../reading/threeMf';
import { UnreadableFile } from '../reading/types';
import { openZip } from '../reading/zip';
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
}

export interface Shapes {
  placed: Placed[];
  bounds: Bounds;
  triangleCount: number;
}

/** Pieces that change how others are printed, and aren't seen themselves. */
const NOT_SEEN = ['NegativeVolume', 'SupportEnforcer', 'SupportBlocker', 'ParameterModifier'];
/** For a triangle that isn't seen, or that was cut up into others. */
const NONE = 255;

const TAGS =
  /<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"|<triangle\s+v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"(?:[^>]*?mmu_segmentation="([0-9A-Fa-f]+)")?|<(?:\w+:)?(object|component|item)\s([^>]*)>/g;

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
  components: { id: number; matrix: Matrix }[];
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

/** Reads what a 3MF looks like: every shape that will be printed, and the filament of each triangle. */
export async function readShapes(file: Blob): Promise<Shapes> {
  const zip = await openZip(file);
  const [settingsText, objectsText, model] = await Promise.all([
    zip.text(SETTINGS),
    zip.text(OBJECTS),
    zip.stream(MODEL),
  ]);
  if (!model) throw new UnreadableFile("There's no model in this file.");
  const { objects, items } = await readObjects(model);

  let filamentsOf: (id: number, count: number) => Uint8Array;
  if (objectsText) {
    const pieces = readPieces(new Settings(settingsText ?? ''), parseXml(objectsText));
    filamentsOf = (id, count) => fill(count, pieces.get(id));
  } else {
    const indexes = plainIndexes(await scanModel((await zip.stream(MODEL))!));
    filamentsOf = (id, count) => new Uint8Array(count).fill(indexes.get(id) ?? 1);
  }

  const meshes = new Map<number, Mesh>();
  const placed: Placed[] = [];
  /** `depth` stops a file whose objects contain each other. */
  function place(id: number, matrix: Matrix, owner: number, depth = 0) {
    const raw = objects.get(id);
    if (!raw || depth > 8) return;
    if (raw.corners.length > 0) {
      let mesh = meshes.get(id);
      if (!mesh) {
        // Without settings, the color is that of the whole, not of what it's made of.
        const count = raw.corners.length / 3;
        mesh = toMesh(raw, filamentsOf(objectsText ? id : owner, count));
        meshes.set(id, mesh);
      }
      if (mesh.groups.length > 0) placed.push({ mesh, matrix });
    }
    for (const part of raw.components) {
      place(part.id, multiply(matrix, part.matrix), owner, depth + 1);
    }
  }
  for (const { id, matrix } of items) place(id, matrix, id);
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

async function readObjects(model: ReadableStream<Uint8Array>) {
  const objects = new Map<number, RawObject>();
  const items: { id: number; matrix: Matrix }[] = [];
  let current: RawObject | undefined;

  await readTags(model, (text) => {
    for (const match of text.matchAll(TAGS)) {
      const [, x, y, z, a, b, c, paint, tag, rest] = match;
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
          objects.set(Number(values.id), current);
          continue;
        }
        const one = { id: Number(values.objectid), matrix: matrixOf(values.transform) };
        if (tag === 'component') current?.components.push(one);
        else if (values.printable !== '0') items.push(one);
      }
    }
  });
  return { objects, items };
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
  return { positions: positions.done().slice(), corners: sorted, groups };
}

function joined<T extends Uint8Array | Uint32Array>(first: T, second: ArrayLike<number>): T {
  if (second.length === 0) return first;
  const Kind = first.constructor as new (length: number) => T;
  const both = new Kind(first.length + second.length);
  both.set(first);
  both.set(second, first.length);
  return both;
}
