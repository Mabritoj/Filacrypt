import {
  bambuFile,
  bambuPart,
  bambuPlate,
  metadata,
  projectFile,
  TWO_COLORS,
  zipFile,
} from '../../../test/printFiles';
import { readShapes, type Shapes } from './readShapes';

/** A flat square of two triangles, `size` mm wide. */
const square = (size = 10, paint: (string | undefined)[] = []) =>
  `<mesh><vertices>${[
    [0, 0],
    [size, 0],
    [size, size],
    [0, size],
  ]
    .map(([x, y]) => `<vertex x="${x}" y="${y}" z="0"/>`)
    .join('')}</vertices><triangles>${['v1="0" v2="1" v3="2"', 'v1="0" v2="2" v3="3"']
    .map(
      (corners, i) =>
        `<triangle ${corners}${paint[i] ? ` slic3rpe:mmu_segmentation="${paint[i]}"` : ''}/>`,
    )
    .join('')}</triangles></mesh>`;

const volume = (first: number, last: number, own: Record<string, string | number> = {}) =>
  `<volume firstid="${first}" lastid="${last}">${metadata({ volume_type: 'ModelPart', ...own })}</volume>`;

const read = async (model: string, objects: string, settings = TWO_COLORS) =>
  readShapes(await projectFile('lamp.3mf', { model, objects, settings }));

const groupsOf = ({ placed }: Shapes) =>
  placed.map(({ mesh }) => mesh.groups.map(({ filament, count }) => [filament, count]));

const beds = ({ placed }: Shapes) => placed.map(({ bed }) => bed);

/** How much each filament covers, in square mm. */
function areas({ placed }: Shapes): Record<number, number> {
  const areas: Record<number, number> = {};
  for (const { positions: p, corners, groups } of placed.map(({ mesh }) => mesh)) {
    for (const { filament, start, count } of groups) {
      for (let i = start; i < start + count; i++) {
        const [a, b, c] = [0, 1, 2].map((corner) => corners[i * 3 + corner] * 3);
        const twice = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1]);
        areas[filament] = (areas[filament] ?? 0) + twice / 2;
      }
    }
  }
  return areas;
}

describe('the filament of each triangle', () => {
  it('is that of its piece, or else of the object', async () => {
    const shapes = await read(
      `<object id="1">${square()}</object><item objectid="1"/>`,
      `<object id="1">${metadata({ extruder: 3 })}${volume(0, 0)}${volume(1, 1, { extruder: 2 })}</object>`,
    );
    expect(groupsOf(shapes)).toEqual([
      [
        [2, 1],
        [3, 1],
      ],
    ]);
    expect(shapes.triangleCount).toBe(2);
  });

  it("leaves out pieces that aren't printed themselves", async () => {
    const shapes = await read(
      `<object id="1">${square()}</object><item objectid="1"/>`,
      `<object id="1">${volume(0, 0)}${volume(1, 1, { volume_type: 'SupportBlocker' })}</object>`,
    );
    expect(groupsOf(shapes)).toEqual([[[1, 1]]]);
  });

  it("is the one it's painted with", async () => {
    const shapes = await read(
      `<object id="1">${square(10, ['8', undefined])}</object><item objectid="1"/>`,
      `<object id="1">${volume(0, 1)}</object>`,
    );
    expect(areas(shapes)).toEqual({ 1: 50, 2: 50 });
  });

  // The last digit says how it's split, and the ones before it are its pieces, the last one first.
  it.each([
    ['in two', '481', { 1: 25 + 50, 2: 25 }],
    ['in three', '4882', { 1: 50 + 12.5, 2: 37.5 }],
    ['in four', '48883', { 1: 50 + 12.5, 2: 37.5 }],
    ['in two, one of them again', '48181', { 1: 50 + 12.5, 2: 12.5 + 25 }],
    ['with a high filament', '40C1', { 1: 50 + 25, 3: 25 }],
  ])('follows a triangle that is split %s', async (_how, code, expected) => {
    const shapes = await read(
      `<object id="1">${square(10, [code, undefined])}</object><item objectid="1"/>`,
      `<object id="1">${volume(0, 1)}</object>`,
    );
    expect(areas(shapes)).toEqual(expected);
  });

  it('is by color in a file from outside a slicer', async () => {
    const file = await zipFile('plain.3mf', {
      '3D/3dmodel.model': `<model><basematerials id="9"><base name="a" displaycolor="#FF0000"/><base name="b" displaycolor="#00FF00"/></basematerials><object id="1" pid="9" pindex="0">${square()}</object><object id="2" pid="9" pindex="1"><components><component objectid="3"/></components></object><object id="3">${square()}</object><item objectid="1"/><item objectid="2"/></model>`,
    });
    expect(groupsOf(await readShapes(file))).toEqual([[[1, 2]], [[2, 2]]]);
  });
});

describe('where shapes stand', () => {
  const twice = (second: string) =>
    read(
      `<object id="1">${square()}</object><item objectid="1"/><item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${second}"/>`,
      `<object id="1">${volume(0, 1)}</object>`,
    );

  it('shows the same shape in every place it has', async () => {
    const { placed, bounds } = await twice('15 0 0');
    expect(placed).toHaveLength(2);
    expect(placed[0].mesh).toBe(placed[1].mesh);
    expect(bounds).toEqual({ min: [0, 0, 0], max: [25, 10, 0] });
  });

  it('brings beds that are far apart together', async () => {
    const { bounds } = await twice('400 300 0');
    expect(bounds.max).toEqual([40, 40, 0]);
  });

  it('says which bed each is on, as far as there are beds', async () => {
    const at = (x: number) => `<item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${x} 0 0"/>`;
    const model = `<object id="1">${square()}</object>${at(100)}${at(1200)}`;
    const settings = { ...TWO_COLORS, bed_shape: '0x0,1000x0,1000x1000,0x1000' };
    expect(beds(await read(model, `<object id="1">${volume(0, 1)}</object>`, settings))).toEqual([
      1, 2,
    ]);
    expect(beds(await read(model, ''))).toEqual([undefined, undefined]);
  });

  it("leaves out what isn't printed", async () => {
    const { placed } = await read(
      `<object id="1">${square()}</object><item objectid="1"/><item objectid="1" printable="0"/>`,
      `<object id="1">${volume(0, 1)}</object>`,
    );
    expect(placed).toHaveLength(1);
  });

  it('puts together what an object is made of, turned as it says', async () => {
    const { bounds } = await read(
      `<object id="1">${square()}</object><object id="2"><components><component objectid="1" transform="0 0 1 0 1 0 -1 0 0 0 0 5"/></components></object><item objectid="2" transform="2 0 0 0 2 0 0 0 2 1 1 1"/>`,
      `<object id="1">${volume(0, 1)}</object>`,
    );
    expect(bounds).toEqual({ min: [1, 1, 11], max: [1, 21, 31] });
  });
});

describe('a Bambu Studio project', () => {
  it('has the shapes from the other files in it, each in the filament of its part', async () => {
    const { placed } = await readShapes(await bambuFile());
    expect(placed.map(({ mesh, matrix }) => [mesh.groups[0].filament, matrix[11]])).toEqual([
      [1, 0],
      [2, 9],
    ]);
  });

  it('counts only the plates with something on them as beds', async () => {
    const plates = [bambuPlate(1, []), bambuPlate(2, [[1, 0]]), bambuPlate(5, [[1, 1]])];
    const shapes = await readShapes(
      await bambuFile('a.3mf', {
        config: `<object id="1">${metadata({ extruder: 1 })}</object>${plates.join('')}`,
        model: `<object id="1">${square()}</object><item objectid="1"/><item objectid="1"/>`,
      }),
    );
    expect(beds(shapes)).toEqual([1, 2]);
  });

  it("shows what is painted, and leaves out what isn't printed or seen", async () => {
    const part = (id: number) => `<component p:path="/3D/Objects/a.model" objectid="${id}"/>`;
    const shapes = await readShapes(
      await bambuFile('a.3mf', {
        config: `<object id="5">${metadata({ extruder: 2 })}${bambuPart(1)}${bambuPart(2, { extruder: 3 }, 'modifier_part')}</object>${bambuPlate(1, [[5, 1]])}`,
        model: `<object id="5"><components>${part(1)}${part(2)}</components></object><item objectid="5"/><item objectid="5"/>`,
        shapes: {
          '3D/Objects/a.model': `<object id="1">${square(10, ['1C']).replace('slic3rpe:mmu_segmentation', 'paint_supports="4" paint_color')}</object><object id="2">${square()}</object>`,
        },
      }),
    );
    expect(groupsOf(shapes)).toEqual([
      [
        [2, 1],
        [4, 1],
      ],
    ]);
  });
});

describe("a file it can't show", () => {
  it.each([
    ['nothing in it', '<object id="1"></object><item objectid="1"/>'],
    [
      'an object that contains itself',
      '<object id="1"><components><component objectid="1"/></components></object><item objectid="1"/>',
    ],
  ])('says so for %s', async (_what, model) => {
    await expect(read(model, '')).rejects.toThrow("There's nothing to print in this file.");
  });

  it("skips a triangle with a corner that isn't there", async () => {
    const broken = square().replace('v3="3"', 'v3="9"');
    const shapes = await read(
      `<object id="1">${broken}</object><item objectid="1"/>`,
      `<object id="1">${volume(0, 1)}</object>`,
    );
    expect(shapes.triangleCount).toBe(1);
  });
});

it('has the color of the whole for a part that is in two of them', async () => {
  const whole = (id: number, color: number) =>
    `<object id="${id}" pid="9" pindex="${color}"><components><component objectid="1"/></components></object>`;
  const file = await zipFile('plain.3mf', {
    '3D/3dmodel.model': `<model><basematerials id="9"><base displaycolor="#FF0000"/><base displaycolor="#00FF00"/></basematerials><object id="1">${square()}</object>${whole(2, 0)}${whole(3, 1)}<item objectid="2"/><item objectid="3"/></model>`,
  });
  expect(groupsOf(await readShapes(file))).toEqual([[[1, 2]], [[2, 2]]]);
});

describe('what a file can do to the page', () => {
  const own = '<object id="1"></object>';

  it('is refused when parts are made of parts, over and over', async () => {
    const nested = Array.from(
      { length: 6 },
      (_, i) =>
        `<object id="${i + 2}"><components>${`<component objectid="${i + 1}"/>`.repeat(8)}</components></object>`,
    ).join('');
    const model = `<object id="1">${square()}</object>${nested}<item objectid="7"/>`;
    await expect(read(model, own)).rejects.toThrow('too much detail');
  });

  it('is refused when it lists more parts than any bed holds', async () => {
    const model = `<object id="1">${square()}</object>${'<item objectid="1"/>'.repeat(30_001)}`;
    await expect(read(model, own)).rejects.toThrow('too much detail');
  });

  it('stops when nobody waits for it anymore', async () => {
    const model = `<object id="1">${square()}</object><item objectid="1"/>`;
    const file = await projectFile('lamp.3mf', { model, objects: own, settings: TWO_COLORS });
    await expect(readShapes(file, AbortSignal.abort())).rejects.toThrow(/abort/i);
  });
});

it('is as large as what can be seen of it', async () => {
  const model = `<object id="1"><mesh><vertices>
    <vertex x="500" y="900" z="0"/><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/>
    </vertices><triangles><triangle v1="1" v2="2" v3="3"/><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object><item objectid="1"/>`;
  const shapes = await read(
    model,
    `<object id="1">${volume(0, 0)}${volume(1, 1, { volume_type: 'SupportBlocker' })}</object>`,
  );
  expect(shapes.bounds).toEqual({ min: [0, 0, 0], max: [1, 1, 0] });
  expect(areas(shapes)).toEqual({ 1: 0.5 });
});
