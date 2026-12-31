import { scanModel, type ModelScan } from './modelScan';
import { colorOf, describeFilament, Settings } from './settings';
import { UnreadableFile, type ParsedFilament, type ParsedFile } from './types';
import { openZip } from './zip';

const MODEL = '3D/3dmodel.model';
const SETTINGS = 'Metadata/Slic3r_PE.config';
const OBJECTS = 'Metadata/Slic3r_PE_model.config';
const HEIGHTS = 'Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml';
const BEDS = 'Metadata/Prusa_Slicer_wipe_tower_information.xml';
const PICTURE = 'Metadata/thumbnail.png';
/** What Bambu Studio and OrcaSlicer call their settings. */
const BAMBU_SETTINGS = 'Metadata/project_settings.config';

/** The settings for what fills a part and what's around it: which filament each uses. */
const PART_KEYS = ['perimeter_extruder', 'infill_extruder', 'solid_infill_extruder'];
const SUPPORT_KEYS = ['support_material_extruder', 'support_material_interface_extruder'];
/** Parts are named after the file they came from. */
const MODEL_ENDING = /\.(3mf|amf|obj|stl|stp|step)$/i;
/** Pieces that aren't printed themselves. A modifier isn't either, but it can change the filament. */
const NOT_PRINTED = ['NegativeVolume', 'SupportEnforcer', 'SupportBlocker'];

/** A `.3mf` file: a project saved by PrusaSlicer, or a plain model. */
export async function read3mf(file: File): Promise<ParsedFile> {
  const zip = await openZip(file);
  if (zip.has(BAMBU_SETTINGS)) {
    throw new UnreadableFile("Projects from Bambu Studio and OrcaSlicer can't be read yet.");
  }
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
  const filaments = objectsText
    ? projectFilaments(settings, parseXml(objectsText), scan, heightsText)
    : plainFilaments(scan);
  if (filaments.length === 0) throw new UnreadableFile("There's nothing to print in this file.");

  return {
    name: file.name,
    kind: 'model',
    // One entry per bed. A project from before there were several has one, or none.
    bedCount: Math.max(1, bedsText?.match(/<wipe_tower_information[\s>/]/g)?.length ?? 1),
    filaments,
    picture: picture && new Blob([picture], { type: 'image/png' }),
  };
}

function parseXml(text: string): Document {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new UnreadableFile('This file is damaged.');
  return xml;
}

/** The settings of an object or a piece of it: its own ones only. */
const ownSettings = (element: Element): Map<string, string> =>
  new Map(
    [...element.children]
      .filter(({ tagName }) => tagName === 'metadata')
      .map((item) => [item.getAttribute('key') ?? '', item.getAttribute('value') ?? '']),
  );

/** Which filament each kind of line uses, once an object or a piece of it has its say. */
function withOwn(inherited: number[], own: Map<string, string>): number[] {
  const forAll = Number(own.get('extruder')) || 0;
  return PART_KEYS.map((key, i) => Number(own.get(key)) || forAll || inherited[i]);
}

function projectFilaments(
  settings: Settings,
  objects: Document,
  { painted, printed }: ModelScan,
  heightsText: string | undefined,
): ParsedFilament[] {
  /** The parts printed with each filament. */
  const used = new Map<number, Set<string>>();
  const mark = (index: number, part?: string) => {
    if (index < 1) return;
    const parts = used.get(index) ?? new Set();
    if (part) parts.add(part.replace(MODEL_ENDING, ''));
    used.set(index, parts);
  };
  const defaults = PART_KEYS.map((key) => settings.number(key) || 1);

  for (const object of objects.querySelectorAll('config > object')) {
    const id = Number(object.getAttribute('id'));
    const copies = Number(object.getAttribute('instances_count')) || 1;
    // Each copy has the next ID. One that isn't printed is marked so in the model.
    if (!Array.from({ length: copies }, (_, i) => id + i).some((copy) => printed.has(copy)))
      continue;

    const own = ownSettings(object);
    const name = own.get('name') ?? '';
    const forObject = withOwn(defaults, own);
    const pieces = [...object.querySelectorAll(':scope > volume')]
      .map(ownSettings)
      .filter((piece) => !NOT_PRINTED.includes(piece.get('volume_type') ?? ''));
    for (const piece of pieces) {
      const part = pieces.length > 1 ? (piece.get('name') ?? name) : name;
      withOwn(forObject, piece).forEach((index) => mark(index, part));
    }
    if (pieces.length === 0) forObject.forEach((index) => mark(index, name));
    painted.get(id)?.forEach((index) => mark(index, name));

    const setting = (key: string) => Number(own.get(key) ?? settings.get(key)) || 0;
    if (setting('support_material') || setting('raft_layers')) {
      SUPPORT_KEYS.forEach((key) => mark(setting(key)));
    }
  }

  const changes = readChanges(heightsText);
  changes.filter(({ colorHex }) => !colorHex).forEach(({ index }) => mark(index));
  if (used.size > 1 && settings.number('wipe_tower')) mark(settings.number('wipe_tower_extruder'));

  return [...used]
    .sort(([a], [b]) => a - b)
    .flatMap(([index, parts]) => {
      const filament = { index, ...describeFilament(settings, index), parts: [...parts] };
      const colors = new Set(
        changes.flatMap((change) => (change.index === index ? (change.colorHex ?? []) : [])),
      );
      colors.delete(filament.colorHex ?? '');
      return [
        filament,
        ...[...colors].map((colorHex) => ({ ...filament, colorHex, isStarterColor: undefined })),
      ];
    });
}

/** What happens at a height: another filament by hand, with its color, or another tool, without one. */
function readChanges(text: string | undefined): { index: number; colorHex?: string }[] {
  if (!text) return [];
  return [...parseXml(text).querySelectorAll('code')].flatMap((code) => {
    const [type, gcode] = ['type', 'gcode'].map((name) => code.getAttribute(name));
    const index = Number(code.getAttribute('extruder'));
    // Older versions only have the G-code.
    if (type === '0' || (type === null && gcode === 'M600')) {
      const colorHex = colorOf(code.getAttribute('color') ?? undefined);
      return colorHex ? [{ index, colorHex }] : [];
    }
    return type === '2' || (type === null && gcode === 'tool_change') ? [{ index }] : [];
  });
}

/** A model without slicer settings: one filament per color in it. */
function plainFilaments({ objects, printed }: ModelScan): ParsedFilament[] {
  const byColor = new Map<string | undefined, Set<string>>();
  for (const id of printed) {
    const { name, colorHex } = objects.get(id) ?? {};
    const color = colorOf(colorHex);
    const parts = byColor.get(color) ?? new Set();
    if (name) parts.add(name);
    byColor.set(color, parts);
  }
  return [...byColor].map(([colorHex, parts], i) => ({
    index: i + 1,
    colorHex,
    parts: [...parts],
  }));
}
