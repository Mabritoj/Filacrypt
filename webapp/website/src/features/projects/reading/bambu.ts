import { FilamentUse, type Change } from './filamentUse';
import { MODEL, scanModel, type ModelItem, type ModelScan } from './modelScan';
import { colorOf, materialOf, Settings } from './settings';
import { UnreadableFile, type ParsedFile } from './types';
import { ownSettings, parseXml } from './xml';
import type { ZipFile } from './zip';

const SETTINGS = 'Metadata/project_settings.config';
const OBJECTS = 'Metadata/model_settings.config';
const HEIGHTS = 'Metadata/custom_gcode_per_layer.xml';

/** The settings for which filament each kind of line uses, the outer wall first. */
const LINE_KEYS = ['wall_filament', 'sparse_infill_filament', 'solid_infill_filament'];
/** What they are called in OrcaSlicer since 2.4. */
const ORCA_LINE_KEYS = [
  'outer_wall_filament_id',
  'inner_wall_filament_id',
  'sparse_infill_filament_id',
  'internal_solid_filament_id',
  'top_surface_filament_id',
  'bottom_surface_filament_id',
];
const SUPPORT_KEYS = ['support_filament', 'support_interface_filament'];
/** Parts that aren't printed themselves. A modifier isn't either, but it can change the filament. */
const NOT_PRINTED = ['negative_part', 'support_enforcer', 'support_blocker'];
const MODIFIER = 'modifier_part';

/** A part of an object, by the ID the model has for it. */
export interface BambuPart {
  id: number;
  name?: string;
  /** The filaments it's printed with, that of its outer wall first. None when it isn't printed. */
  filaments: number[];
  isSeen: boolean;
}

interface BambuObject {
  name?: string;
  filaments: number[];
  parts: BambuPart[];
  own: Map<string, string>;
}

/** What Bambu Studio and OrcaSlicer say about the objects in a project. */
export interface BambuProject {
  settings: Settings;
  objects: Map<number, BambuObject>;
  plates: Plate[];
}

interface Plate {
  id: number;
  /** An object, and which of its copies. */
  copies: string[];
  picture?: string;
  isSliced: boolean;
}

/** Whether a 3MF was saved by Bambu Studio, or by OrcaSlicer, which is made from it. */
export const isBambu = (zip: ZipFile): boolean => zip.has(SETTINGS) || zip.has(OBJECTS);

export async function readBambuProject(zip: ZipFile): Promise<BambuProject> {
  const [settingsText, objectsText] = await Promise.all([zip.text(SETTINGS), zip.text(OBJECTS)]);
  const settings = Settings.fromJson(settingsText || '{}');
  const config = parseXml(objectsText || '<config/>');
  return {
    settings,
    objects: new Map(
      [...config.querySelectorAll('config > object')].map((object) => [
        Number(object.getAttribute('id')),
        readObject(settings, object),
      ]),
    ),
    plates: [...config.querySelectorAll('config > plate')].map((plate, i) => {
      const own = ownSettings(plate);
      const id = Number(own.get('plater_id')) || i + 1;
      return {
        id,
        copies: [...plate.querySelectorAll(':scope > model_instance')].map((instance) => {
          const copy = ownSettings(instance);
          return copyKey(Number(copy.get('object_id')), Number(copy.get('instance_id')) || 0);
        }),
        picture: own.get('thumbnail_file'),
        isSliced: Boolean(own.get('gcode_file')),
      };
    }),
  };
}

const copyKey = (id: number, copy: number) => `${id} ${copy}`;

function readObject(settings: Settings, object: Element): BambuObject {
  const orcaKeys = ORCA_LINE_KEYS.filter((key) => settings.get(key) !== undefined);
  const keys = orcaKeys.length > 0 ? orcaKeys : LINE_KEYS;
  const own = ownSettings(object);
  const number = (from: Map<string, string>, key: string) => Number(from.get(key)) || 0;

  /** A choice for one kind of line wins from that for the whole part, also when it's made for the project. */
  const filamentsOf = (part: Map<string, string>) =>
    keys.map((key) => {
      const closest = part.has(key) ? part : own;
      const project = settings.number(key);
      // Before there was a choice, every project said 1.
      const isChosen = project > 1 || (project === 1 && key.endsWith('_id'));
      return (
        number(closest, key) ||
        (!closest.has(key) && isChosen ? project : 0) ||
        number(part, 'extruder') ||
        number(own, 'extruder') ||
        1
      );
    });

  return {
    own,
    name: own.get('name'),
    filaments: filamentsOf(own),
    parts: [...object.querySelectorAll(':scope > part')].map((element) => {
      const type = element.getAttribute('subtype') ?? '';
      const part = ownSettings(element);
      let filaments: number[] = [];
      if (type === MODIFIER) {
        // Whatever it doesn't say stays as it is in the parts around it.
        filaments = ['extruder', ...keys].map((key) => number(part, key)).filter(Boolean);
      } else if (!NOT_PRINTED.includes(type)) {
        filaments = filamentsOf(part);
      }
      return {
        id: Number(element.getAttribute('id')),
        name: part.get('name'),
        filaments,
        isSeen: type !== MODIFIER && !NOT_PRINTED.includes(type),
      };
    }),
  };
}

/**
 * The plate each item of the model is on, in the same order. Nothing for one
 * that isn't printed: switched off, or beside the plates.
 */
export function platesOf({ plates }: BambuProject, items: ModelItem[]): (Plate | undefined)[] {
  // A file from another program may not say what is where.
  const isUnsaid = plates.every(({ copies }) => copies.length === 0);
  const only = plates[0] ?? { id: 1, copies: [], isSliced: false };
  const counts = new Map<number, number>();
  return items.map(({ id, isPrinted }) => {
    const copy = counts.get(id) ?? 0;
    counts.set(id, copy + 1);
    if (!isPrinted) return undefined;
    return isUnsaid ? only : plates.find(({ copies }) => copies.includes(copyKey(id, copy)));
  });
}

/** The number of each plate that is used, by its ID: empty ones don't count. */
export function bedsOfPlates(plates: (Plate | undefined)[]): Map<number, number> {
  const used = new Set(plates.flatMap((plate) => plate?.id ?? []));
  return new Map([...used].sort((a, b) => a - b).map((id, i) => [id, i + 1]));
}

/** Which part each component of an object is. The same shape can be in it twice, as two parts. */
export function matchParts(parts: BambuPart[], ids: number[]): (BambuPart | undefined)[] {
  const left = [...parts];
  return ids.map((id) => {
    const at = left.findIndex((part) => part.id === id);
    return at < 0 ? undefined : left.splice(at, 1)[0];
  });
}

/** A project saved by Bambu Studio or OrcaSlicer. */
export async function readBambu(zip: ZipFile, name: string): Promise<ParsedFile> {
  const project = await readBambuProject(zip);
  const model = await zip.stream(MODEL);
  if (!model) throw new UnreadableFile("There's no model in this file.");
  const scan = await scanModel(model);

  const placed = platesOf(project, scan.items).flatMap((plate, i) =>
    plate ? [{ plate, id: scan.items[i].id }] : [],
  );
  if (placed.length === 0) {
    throw new UnreadableFile(
      project.plates.some(({ isSliced }) => isSliced)
        ? "Sliced files from Bambu Studio and OrcaSlicer can't be read yet. Add the project they were made from."
        : "There's nothing to print in this file.",
    );
  }

  const bedOf = bedsOfPlates(placed.map(({ plate }) => plate));
  const { settings, objects } = project;
  const painted = await paintedParts(zip, scan, new Set(placed.map(({ id }) => id)));
  const use = new FilamentUse();

  for (const { plate, id } of placed) {
    const beds = [bedOf.get(plate.id)!];
    const object = objects.get(id);
    const components = scan.objects.get(id)?.components ?? [];
    const named = object?.name ?? scan.objects.get(id)?.name;
    const parts = object?.parts ?? [];
    const isSeveral = parts.filter(({ isSeen }) => isSeen).length > 1;
    const partName = (part?: BambuPart) => (isSeveral && part?.name) || named;

    if (parts.length === 0) {
      (object?.filaments ?? [1]).forEach((index) => use.mark(index, beds, named));
    }
    for (const part of parts) {
      const shown = part.isSeen ? partName(part) : named;
      part.filaments.forEach((index) => use.mark(index, beds, shown));
    }
    const matched = matchParts(
      parts,
      components.map((component) => component.id),
    );
    components.forEach((component, i) => {
      if (matched[i]?.isSeen === false) return;
      painted(component).forEach((index) => use.mark(index, beds, partName(matched[i])));
    });
    painted({ id }).forEach((index) => use.mark(index, beds, named));

    const setting = (key: string) => Number(object?.own.get(key) ?? settings.get(key)) || 0;
    if (setting('enable_support') || setting('raft_layers')) {
      SUPPORT_KEYS.forEach((key) => use.mark(setting(key), beds));
    }
  }

  const changes = readChanges(await zip.text(HEIGHTS), bedOf);
  changes.filter(({ colorHex }) => !colorHex).forEach(({ index, bed }) => use.mark(index, [bed]));
  if (settings.number('enable_prime_tower')) {
    use.markTower(settings.number('wipe_tower_filament'), true);
  }

  const first = placed.find(({ plate }) => bedOf.get(plate.id) === 1)!.plate;
  const picture = await zip.bytes(first.picture || `Metadata/plate_${first.id}.png`);
  const [colors, types] = ['filament_colour', 'filament_type'].map((key) => settings.list(key));
  return {
    name,
    kind: 'model',
    bedCount: bedOf.size,
    filaments: use.list(
      (index) => ({
        colorHex: colorOf(colors[index - 1]),
        materialType: materialOf(types[index - 1]),
      }),
      changes,
      bedOf.size > 1,
    ),
    picture: picture && new Blob([picture], { type: 'image/png' }),
  };
}

/** The filaments a part is painted with. Shapes are in files of their own inside the 3MF. */
async function paintedParts(zip: ZipFile, main: ModelScan, ids: Set<number>) {
  const scans = new Map<string | undefined, ModelScan>([[undefined, main]]);
  for (const id of ids) {
    for (const { path } of main.objects.get(id)?.components ?? []) {
      if (scans.has(path)) continue;
      const stream = await zip.stream(path!);
      if (!stream) throw new UnreadableFile('This file is damaged.');
      scans.set(path, await scanModel(stream));
    }
  }
  return ({ path, id }: { path?: string; id: number }) => [
    ...(scans.get(path)?.painted.get(id) ?? []),
  ];
}

function readChanges(text: string | undefined, bedOf: Map<number, number>): Change[] {
  if (!text) return [];
  return [...parseXml(text).querySelectorAll('plate')].flatMap((plate) => {
    const bed = bedOf.get(Number(plate.querySelector('plate_info')?.getAttribute('id')));
    if (!bed) return [];
    return [...plate.querySelectorAll('layer')].flatMap((layer) => {
      const index = Number(layer.getAttribute('extruder'));
      const type = layer.getAttribute('type');
      const colorHex = colorOf(layer.getAttribute('color') ?? undefined);
      if (type === '0') return colorHex ? [{ index, bed, colorHex }] : [];
      return type === '2' ? [{ index, bed }] : [];
    });
  });
}
