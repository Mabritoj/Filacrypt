import { isBambu, readBambu } from './bambu';
import { bedFinder } from './bedLayout';
import { FilamentUse, type Change } from './filamentUse';
import { MODEL, scanModel, type ModelScan } from './modelScan';
import { colorOf, describeFilament, Settings } from './settings';
import { UnreadableFile, type ParsedFilament, type ParsedFile } from './types';
import { ownSettings, parseXml } from './xml';
import { openZip } from './zip';

export const SETTINGS = 'Metadata/Slic3r_PE.config';
export const OBJECTS = 'Metadata/Slic3r_PE_model.config';
const HEIGHTS = 'Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml';
const BEDS = 'Metadata/Prusa_Slicer_wipe_tower_information.xml';
const PICTURE = 'Metadata/thumbnail.png';

/** The settings for what fills a part and what's around it: which filament each uses. */
const PART_KEYS = ['perimeter_extruder', 'infill_extruder', 'solid_infill_extruder'];
const SUPPORT_KEYS = ['support_material_extruder', 'support_material_interface_extruder'];
/** Pieces that aren't printed themselves. A modifier isn't either, but it can change the filament. */
const NOT_PRINTED = ['NegativeVolume', 'SupportEnforcer', 'SupportBlocker'];

/** A `.3mf` file: a project saved by a slicer, or a plain model. */
export async function read3mf(file: File): Promise<ParsedFile> {
  const zip = await openZip(file);
  if (isBambu(zip)) return readBambu(zip, file.name);
  const [settingsText, objectsText, heightsText, bedsText, picture] = await Promise.all([
    zip.text(SETTINGS),
    zip.text(OBJECTS),
    zip.text(HEIGHTS),
    zip.text(BEDS),
    zip.bytes(PICTURE),
  ]);
  const model = await zip.stream(MODEL);
  if (!model) throw new UnreadableFile("There's no model in this file.");

  const scan = await scanModel(model);
  const settings = new Settings(settingsText ?? '');
  // One entry per bed. A project from before there were several has one, or none.
  const bedCount = Math.max(1, bedsText?.match(/<wipe_tower_information[\s>/]/g)?.length ?? 1);
  const filaments = objectsText
    ? projectFilaments(settings, parseXml(objectsText), scan, heightsText, bedCount)
    : plainFilaments(scan);
  if (filaments.length === 0) throw new UnreadableFile("There's nothing to print in this file.");

  return {
    name: file.name,
    kind: 'model',
    bedCount,
    filaments,
    picture: picture && new Blob([picture], { type: 'image/png' }),
  };
}

/** Which filament each kind of line uses, once an object or a piece of it has its say. */
export function withOwn(inherited: number[], own: Map<string, string>): number[] {
  const forAll = Number(own.get('extruder')) || 0;
  return PART_KEYS.map((key, i) => Number(own.get(key)) || forAll || inherited[i]);
}

/** Which filament each kind of line uses, as long as an object doesn't say. */
export const defaultFilaments = (settings: Settings): number[] =>
  PART_KEYS.map((key) => settings.number(key) || 1);

function projectFilaments(
  settings: Settings,
  objects: Document,
  { painted, printed }: ModelScan,
  heightsText: string | undefined,
  bedCount: number,
): ParsedFilament[] {
  const use = new FilamentUse();
  const bedAt = bedFinder(settings);
  const bedOf = new Map(
    [...printed].map(([id, position]) => [id, bedCount === 1 ? 1 : bedAt(position)]),
  );
  const isOnBed = (bed?: number) => bed !== undefined && bed <= bedCount;
  // One part that is off the beds, and it can't be said which bed needs what.
  const areBedsKnown = bedCount > 1 && [...bedOf.values()].every(isOnBed);
  const defaults = defaultFilaments(settings);

  for (const object of objects.querySelectorAll('config > object')) {
    const id = Number(object.getAttribute('id'));
    const copies = Number(object.getAttribute('instances_count')) || 1;
    // Each copy has the next ID. One that isn't printed is marked so in the model.
    const standing = Array.from({ length: copies }, (_, i) => id + i).filter((copy) =>
      printed.has(copy),
    );
    if (standing.length === 0) continue;
    const beds = standing.map((copy) => bedOf.get(copy)!);

    const own = ownSettings(object);
    const name = own.get('name') ?? '';
    const forObject = withOwn(defaults, own);
    const pieces = [...object.querySelectorAll(':scope > volume')]
      .map(ownSettings)
      .filter((piece) => !NOT_PRINTED.includes(piece.get('volume_type') ?? ''));
    for (const piece of pieces) {
      const part = pieces.length > 1 ? (piece.get('name') ?? name) : name;
      withOwn(forObject, piece).forEach((index) => use.mark(index, beds, part));
    }
    if (pieces.length === 0) forObject.forEach((index) => use.mark(index, beds, name));
    painted.get(id)?.forEach((index) => use.mark(index, beds, name));

    const setting = (key: string) => Number(own.get(key) ?? settings.get(key)) || 0;
    if (setting('support_material') || setting('raft_layers')) {
      SUPPORT_KEYS.forEach((key) => use.mark(setting(key), beds));
    }
  }

  const changes = readChanges(heightsText);
  changes.filter(({ colorHex }) => !colorHex).forEach(({ index, bed }) => use.mark(index, [bed]));
  if (settings.number('wipe_tower')) {
    use.markTower(settings.number('wipe_tower_extruder'), areBedsKnown);
  }
  return use.list((index) => describeFilament(settings, index), changes, areBedsKnown);
}

function readChanges(text: string | undefined): Change[] {
  if (!text) return [];
  // A list for each bed, with nothing around them: that alone isn't valid XML.
  const lists = `<beds>${text.replace(/^\s*<\?xml.*?\?>/, '')}</beds>`;
  return [...parseXml(lists).querySelectorAll('code')].flatMap((code) => {
    const [type, gcode] = ['type', 'gcode'].map((name) => code.getAttribute(name));
    const index = Number(code.getAttribute('extruder'));
    // Each bed has its own list. From before there were several, there's one without a number.
    const bed = Number(code.parentElement?.getAttribute('bed_idx') ?? 0) + 1;
    // Older versions only have the G-code.
    if (type === '0' || (type === null && gcode === 'M600')) {
      const colorHex = colorOf(code.getAttribute('color') ?? undefined);
      return colorHex ? [{ index, bed, colorHex }] : [];
    }
    return type === '2' || (type === null && gcode === 'tool_change') ? [{ index, bed }] : [];
  });
}

/** A model without slicer settings: one filament per color in it. */
function plainFilaments(scan: ModelScan): ParsedFilament[] {
  const filaments: ParsedFilament[] = [];
  for (const [id, index] of plainIndexes(scan)) {
    const { name, colorHex } = scan.objects.get(id) ?? {};
    const filament = (filaments[index - 1] ??= { index, colorHex: colorOf(colorHex), parts: [] });
    if (name && !filament.parts.includes(name)) filament.parts.push(name);
  }
  return filaments;
}

/** The place of each object's color, by the object's ID. */
export function plainIndexes({ objects, printed }: ModelScan): Map<number, number> {
  const colors: (string | undefined)[] = [];
  return new Map(
    [...printed.keys()].map((id) => {
      const color = colorOf(objects.get(id)?.colorHex);
      if (!colors.includes(color)) colors.push(color);
      return [id, colors.indexOf(color) + 1];
    }),
  );
}
