import type { Shapes } from './readShapes';

/** Where it's looked at from. */
export interface Look {
  /** Around and over the model, in radians. */
  turn: number;
  tilt: number;
  /** 1 shows all of it, and more is closer. */
  zoom: number;
  /** How far it's moved aside, as part of half the height of the view. */
  moveX: number;
  moveY: number;
}

export const START: Look = { turn: 0.5, tilt: 0.3, zoom: 1, moveX: 0, moveY: 0 };

const between = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keeps the model the right way up, and in sight. */
export function limited({ turn, tilt, zoom: wanted, moveX, moveY }: Look): Look {
  const zoom = between(wanted, 0.6, 12);
  return {
    turn,
    tilt: between(tilt, -Math.PI / 2, Math.PI / 2),
    zoom,
    moveX: between(moveX, -zoom, zoom),
    moveY: between(moveY, -zoom, zoom),
  };
}

export interface Drawing {
  draw(look: Look): void;
  /** `#rrggbb` by filament. */
  setColors(colors: ReadonlyMap<number, string>): void;
  /** Shows the parts of these filaments, and the rest as glass. Without any, all of it. */
  setHighlight(filaments: number[] | undefined): void;
  /** A small picture of the parts of some filaments, or nothing when it can't be drawn now. */
  takePicture(filaments: number[]): string | undefined;
  dispose(): void;
}

/** How far away it's looked at from, in times its own size. Further is flatter. */
const LENS = 4;
/** The part of the view it fills at the start. */
const MARGIN = 0.92;
const UNKNOWN: Rgb = [0.6, 0.6, 0.6];
const GLASS: Rgb = [0.6, 0.6, 0.6];
const GLASS_SEEN = 0.34;
/** In pixels: twice as many as they're shown with, for a sharp screen. */
const PICTURE = { width: 176, height: 136 };

type Rgb = [red: number, green: number, blue: number];
const rgbOf = (hex: string): Rgb =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as Rgb;

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 position;
uniform mat4x3 place;
uniform vec3 center;
uniform vec2 angles;
uniform vec4 view; // lens, 1 / width over height, distance, radius
uniform vec2 move;
out vec3 at;
void main() {
  vec3 p = place * vec4(position, 1.0) - center;
  float s = sin(angles.x), c = cos(angles.x);
  p = vec3(c * p.x + s * p.y, c * p.y - s * p.x, p.z);
  s = sin(angles.y);
  c = cos(angles.y);
  // Right, up and away.
  at = vec3(p.x, c * p.z + s * p.y, c * p.y - s * p.z);
  float far = view.z + view.w, near = max(view.z - view.w, far * 0.002);
  float depth = view.z + at.z;
  gl_Position = vec4(
    (at.x * view.x + move.x * depth) * view.y,
    at.y * view.x + move.y * depth,
    ((far + near) * depth - 2.0 * far * near) / (far - near),
    depth);
}`;

// The side of a triangle comes from its neighbors on the screen, so none have to be kept.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 at;
uniform vec3 color;
uniform float seen;
out vec4 result;
void main() {
  vec3 side = normalize(cross(dFdx(at), dFdy(at)));
  if (side.z > 0.0) side = -side;
  float main = max(0.0, dot(side, normalize(vec3(-0.45, 0.65, -0.6))));
  float fill = max(0.0, dot(side, normalize(vec3(0.7, 0.1, -0.5))));
  float shine = pow(max(0.0, dot(side, normalize(vec3(-0.25, 0.35, -1.0)))), 24.0);
  float edge = pow(1.0 + side.z, 3.0);
  // Shine and edges are the same on every color, or black would have no shape.
  vec3 lit = color * (0.32 + 0.6 * main + 0.16 * fill) + 0.07 * shine + 0.1 * edge;
  result = vec4(lit * seen, seen);
}`;

/** Corners looked at for each shape. Enough to fit it, however many it has. */
const SAMPLES = 20_000;

/** Half the width it needs while it turns around, and half the height it has at the start. */
function sizeOf({ placed }: Shapes, center: number[]) {
  const [sin, cos] = [Math.sin(START.turn), Math.cos(START.turn)];
  let [around, tall] = [0, 0];
  for (const { mesh, matrix: m } of placed) {
    const { positions: p } = mesh;
    const step = Math.ceil(p.length / 3 / SAMPLES) * 3;
    for (let i = 0; i < p.length; i += step) {
      const [x, y, z] = [0, 1, 2].map(
        (axis) =>
          p[i] * m[axis] +
          p[i + 1] * m[3 + axis] +
          p[i + 2] * m[6 + axis] +
          m[9 + axis] -
          center[axis],
      );
      const away = cos * y - sin * x;
      around = Math.max(around, Math.hypot(x, y));
      tall = Math.max(tall, Math.abs(Math.cos(START.tilt) * z + Math.sin(START.tilt) * away));
    }
  }
  return { around: around || 1, tall: tall || 1 };
}

/** Draws shapes on a canvas, or `undefined` in a browser that can't. */
export function drawShapes(canvas: HTMLCanvasElement, shapes: Shapes): Drawing | undefined {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl || gl.isContextLost()) return undefined;

  const { min, max } = shapes.bounds;
  const center = min.map((value, axis) => (value + max[axis]) / 2);
  const radius = Math.hypot(...min.map((value, axis) => max[axis] - value)) / 2 || 1;
  const { around, tall } = sizeOf(shapes, center);
  let colors: ReadonlyMap<number, string> = new Map();
  let highlight: number[] | undefined;
  let last: Look | undefined;

  function setUp(gl: WebGL2RenderingContext) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      // Goes once the program does.
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const arrays = new Map<object, WebGLVertexArrayObject>();
    const buffers: WebGLBuffer[] = [];
    const fill = (
      target: GLenum,
      numbers: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
    ) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(target, buffer);
      gl.bufferData(target, numbers, gl.STATIC_DRAW);
      buffers.push(buffer);
    };
    for (const { mesh } of shapes.placed) {
      if (arrays.has(mesh)) continue;
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      fill(gl.ARRAY_BUFFER, mesh.positions);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      fill(gl.ELEMENT_ARRAY_BUFFER, mesh.corners);
      arrays.set(mesh, array);
    }
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    return {
      program,
      arrays,
      buffers,
      place: uniform('place'),
      center: uniform('center'),
      angles: uniform('angles'),
      view: uniform('view'),
      move: uniform('move'),
      color: uniform('color'),
      seen: uniform('seen'),
    };
  }
  let ready = setUp(gl);

  function draw(look: Look) {
    last = look;
    const [width, height] = [canvas.clientWidth, canvas.clientHeight].map((size) =>
      Math.round(size * Math.min(2, window.devicePixelRatio)),
    );
    // Without a size it's on a tab that isn't open.
    if (width > 0 && height > 0) drawAt(look, width, height, highlight);
  }

  function drawParts(isShown: (filament: number) => boolean, glass?: Rgb) {
    if (!gl) return;
    for (const { mesh, matrix } of shapes.placed) {
      gl.bindVertexArray(ready.arrays.get(mesh)!);
      gl.uniformMatrix4x3fv(ready.place, false, matrix);
      for (const { filament, start, count } of mesh.groups) {
        if (!isShown(filament)) continue;
        const hex = colors.get(filament);
        gl.uniform3fv(ready.color, glass ?? (hex ? rgbOf(hex) : UNKNOWN));
        gl.drawElements(gl.TRIANGLES, count * 3, gl.UNSIGNED_INT, start * 12);
      }
    }
  }

  function drawAt(look: Look, width: number, height: number, only: number[] | undefined) {
    if (!gl || gl.isContextLost()) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // It's looked at from afar, and zooming narrows the lens, so it never comes through the glass.
    const distance = radius * LENS;
    const fits = distance * Math.min(width / height / around, 1 / tall) * MARGIN;
    gl.uniform3fv(ready.center, center);
    gl.uniform2f(ready.angles, look.turn, look.tilt);
    gl.uniform4f(ready.view, fits * look.zoom, height / width, distance, radius);
    gl.uniform2f(ready.move, look.moveX, look.moveY);
    gl.uniform1f(ready.seen, 1);
    drawParts((filament) => !only || only.includes(filament));
    if (!only) return;

    // Where the glass is nearest first, and then only that: what's behind it would add up to a fog.
    const isGlass = (filament: number) => !only.includes(filament);
    gl.colorMask(false, false, false, false);
    drawParts(isGlass, GLASS);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    gl.uniform1f(ready.seen, GLASS_SEEN);
    drawParts(isGlass, GLASS);
    gl.disable(gl.BLEND);
  }

  // A phone takes the graphics memory back when it needs it, and may give it again.
  const onLost = (event: Event) => event.preventDefault();
  const onRestored = () => {
    ready = setUp(gl);
    if (last) draw(last);
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    draw,
    setColors: (next) => {
      // A page asks for the same ones each time it renders, and a large model takes a while to draw.
      if ([...next].join() === [...colors].join()) return;
      colors = next;
      if (last) draw(last);
    },
    setHighlight: (next) => {
      if (next?.join() === highlight?.join()) return;
      highlight = next;
      if (last) draw(last);
    },
    takePicture(filaments) {
      if (gl.isContextLost()) return undefined;
      // On the same canvas, so the shapes aren't in memory twice. The screen only sees what's drawn last.
      drawAt(START, PICTURE.width, PICTURE.height, filaments);
      const picture = canvas.toDataURL();
      if (last) draw(last);
      return picture;
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      // The canvas may be drawn on again, so it keeps its context and only gives back the memory.
      ready.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
      ready.arrays.forEach((array) => gl.deleteVertexArray(array));
      gl.deleteProgram(ready.program);
    },
  };
}
