/** Print files made for the tests, laid out like PrusaSlicer's and Bambu Studio's. */

const encode = (text: string) => new TextEncoder().encode(text);
const pack = async (bytes: Uint8Array<ArrayBuffer>, format: CompressionFormat) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream(format)),
    ).arrayBuffer(),
  );
/** Little-endian numbers, each with its size in bytes. */
function numbers(...values: [number, 2 | 4][]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(values.reduce((total, [, size]) => total + size, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [value, size] of values) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return bytes;
}

/** A zip with these files. The first one is only stored, the others are packed. */
export async function zipFile(name: string, files: Record<string, string>): Promise<File> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const list: Uint8Array<ArrayBuffer>[] = [];
  const sizeOf = (chunks: Uint8Array[]) => chunks.reduce((total, { length }) => total + length, 0);
  for (const [i, [path, text]] of Object.entries(files).entries()) {
    const method = i === 0 ? 0 : 8;
    const content = method === 0 ? encode(text) : await pack(encode(text), 'deflate-raw');
    const pathBytes = encode(path);
    const start = sizeOf(parts);
    // The header of the file itself leaves out its size, as slicers that write as they go do.
    parts.push(
      numbers([0x04034b50, 4], [20, 2], [8, 2], [method, 2], [0, 4], [0, 4], [0, 4], [0, 4]),
      numbers([pathBytes.length, 2], [0, 2]),
      pathBytes,
      content,
    );
    list.push(
      numbers([0x02014b50, 4], [20, 2], [20, 2], [8, 2], [method, 2], [0, 4], [0, 4]),
      numbers([content.length, 4], [encode(text).length, 4], [pathBytes.length, 2], [0, 2], [0, 2]),
      numbers([0, 2], [0, 2], [0, 4], [start, 4]),
      pathBytes,
    );
  }
  const count = Object.keys(files).length;
  const end = numbers(
    [0x06054b50, 4],
    [0, 4],
    [count, 2],
    [count, 2],
    [sizeOf(list), 4],
    [sizeOf(parts), 4],
    [0, 2],
  );
  return new File([...parts, ...list, end], name);
}

export interface ProjectOptions {
  settings?: Record<string, string>;
  /** Inside `<config>`. */
  objects?: string;
  /** Inside `<model>`. */
  model?: string;
  heights?: string;
  beds?: number;
  more?: Record<string, string>;
}

const settingLines = (settings: Record<string, string>) =>
  Object.entries(settings)
    .map(([key, value]) => `; ${key} = ${value}`)
    .join('\n');

export const metadata = (values: Record<string, string | number>) =>
  Object.entries(values)
    .map(([key, value]) => `<metadata type="object" key="${key}" value="${value}"/>`)
    .join('');

/** An object of one piece. */
export const object = (id: number, name: string, own: Record<string, string | number> = {}) =>
  `<object id="${id}" instances_count="1">${metadata({ name, ...own })}<volume firstid="0" lastid="1">${metadata({ name, volume_type: 'ModelPart' })}</volume></object>`;

export const TWO_COLORS = {
  extruder_colour: '""',
  filament_colour: '#26272F;#E8621D;#FFFFFF',
  filament_type: 'PLA;PETG;PLA',
};

/** A PrusaSlicer project: a black body and an orange lid, with a third filament that isn't used. */
export function projectFile(
  name = 'lamp.3mf',
  {
    settings = TWO_COLORS,
    objects = object(1, 'Body') + object(2, 'Lid', { extruder: 2 }),
    model = '<resources><object id="1" type="model"></object><object id="2" type="model"></object></resources><build><item objectid="1" printable="1"/><item objectid="2" printable="1"/></build>',
    heights,
    beds,
    more,
  }: ProjectOptions = {},
): Promise<File> {
  return zipFile(name, {
    '3D/3dmodel.model': `<?xml version="1.0"?><model unit="millimeter">${model}</model>`,
    'Metadata/Slic3r_PE.config': settingLines(settings),
    'Metadata/Slic3r_PE_model.config': `<?xml version="1.0"?><config>${objects}</config>`,
    ...(heights && {
      'Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml': `<custom_gcodes_per_print_z>${heights}</custom_gcodes_per_print_z>`,
    }),
    ...(beds && {
      'Metadata/Prusa_Slicer_wipe_tower_information.xml': `<custom>${Array.from({ length: beds }, (_, i) => `<wipe_tower_information bed_idx="${i}" position_x="1"/>`).join('')}</custom>`,
    }),
    ...more,
  });
}

/** The same with shapes in it: a triangle for each of the two, and the lid on a bed of its own if there are two. */
export function solidFile(name?: string, beds = 1): Promise<File> {
  const shape =
    '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="9" y="0" z="0"/><vertex x="0" y="9" z="9"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
  const lidX = beds > 1 ? 450 : 0;
  return projectFile(name, {
    beds,
    settings: { ...TWO_COLORS, bed_shape: '0x0,250x0,250x210,0x210' },
    model: `<resources><object id="1" type="model">${shape}</object><object id="2" type="model">${shape}</object></resources><build><item objectid="1" printable="1"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 ${lidX} 0 0" printable="1"/></build>`,
  });
}

export interface BambuOptions {
  settings?: Record<string, string | string[]>;
  /** Inside `<config>`. */
  config?: string;
  /** Inside `<model>`. */
  model?: string;
  /** Shapes in files of their own, by their path. */
  shapes?: Record<string, string>;
  more?: Record<string, string>;
}

export const bambuPart = (
  id: number,
  own: Record<string, string | number> = {},
  subtype = 'normal_part',
) => `<part id="${id}" subtype="${subtype}">${metadata(own)}</part>`;

/** A plate, with the copies on it: the ID of an object, and which of its copies. */
export const bambuPlate = (id: number, copies: [id: number, copy: number][], own = {}) =>
  `<plate>${metadata({ plater_id: id, ...own })}${copies.map(([object_id, instance_id]) => `<model_instance>${metadata({ object_id, instance_id })}</model_instance>`).join('')}</plate>`;

/** A Bambu Studio project: one object of a black body and an orange lid, whose shapes are in another file. */
export function bambuFile(
  name = 'lamp.3mf',
  {
    settings,
    config = `<object id="3">${metadata({ name: 'Lamp', extruder: 1 })}${bambuPart(1, { name: 'Body.stl' })}${bambuPart(2, { name: 'Lid.stl', extruder: 2 })}</object>${bambuPlate(1, [[3, 0]])}`,
    model = '<resources><object id="3" type="model"><components><component p:path="/3D/Objects/lamp_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/><component p:path="/3D/Objects/lamp_1.model" objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 9"/></components></object></resources><build><item objectid="3" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/></build>',
    shapes,
    more,
  }: BambuOptions = {},
): Promise<File> {
  const shape =
    '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="9" y="0" z="0"/><vertex x="0" y="9" z="9"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
  const files = shapes ?? {
    '3D/Objects/lamp_1.model': `<object id="1">${shape}</object><object id="2">${shape}</object>`,
  };
  return zipFile(name, {
    '3D/3dmodel.model': `<?xml version="1.0"?><model unit="millimeter" xmlns:p="p">${model}</model>`,
    ...Object.fromEntries(
      Object.entries(files).map(([path, objects]) => [
        path,
        `<?xml version="1.0"?><model><resources>${objects}</resources></model>`,
      ]),
    ),
    'Metadata/project_settings.config': JSON.stringify({
      filament_colour: ['#26272F', '#E8621D', '#FFFFFF', '#2F78C4'],
      filament_type: ['PLA', 'PETG', 'PLA', 'PLA-CF'],
      // The color of the nozzle, not of a filament.
      extruder_colour: ['#018001'],
      wall_filament: '1',
      sparse_infill_filament: '1',
      solid_infill_filament: '1',
      ...settings,
    }),
    'Metadata/model_settings.config': `<?xml version="1.0"?><config>${config}</config>`,
    ...more,
  });
}

const PNG = 'iVBORw0KGgo=';

/** A sliced file as text. `used` has the grams per filament. */
export function gcodeFile(name = 'lamp.gcode', used = '10.85, 5.52', settings = TWO_COLORS): File {
  const text = `; generated by PrusaSlicer 2.7.2
;
; thumbnail begin 16x16 12
; ${PNG}
; thumbnail end
G1 X1 Y1
; filament used [mm] = 3637.40, 1808.37
; filament used [g] = ${used}
; total filament used for wipe tower [g] = 3.98
; prusaslicer_config = begin
${settingLines(settings)}
; prusaslicer_config = end
`;
  return new File([text], name);
}

/** The same as PrusaSlicer's binary format, where the settings are packed. */
export async function binaryGcodeFile(name = 'lamp.bgcode', used = '10.85, 5.52'): Promise<File> {
  const block = (type: number, content: Uint8Array<ArrayBuffer>, parameters = numbers([0, 2])) => [
    numbers([type, 2], [0, 2], [content.length, 4]),
    parameters,
    content,
    numbers([0, 4]),
  ];
  const settings = encode(
    Object.entries(TWO_COLORS)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n'),
  );
  const packed = await pack(settings, 'deflate');
  return new File(
    [
      encode('GCDE'),
      numbers([1, 4], [1, 2]),
      ...block(3, encode(`filament used [g]=${used}`)),
      ...block(5, encode('small'), numbers([0, 2], [16, 2], [16, 2])),
      ...block(5, encode('a larger one'), numbers([0, 2], [220, 2], [124, 2])),
      numbers([2, 2], [1, 2], [settings.length, 4], [packed.length, 4], [0, 2]),
      packed,
      numbers([0, 4]),
      ...block(1, encode('G1')),
    ],
    name,
  );
}
