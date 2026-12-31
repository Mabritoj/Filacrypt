import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { IDENTITY } from './geometry';
import { limited, START } from './drawShapes';
import { ModelView } from './ModelView';
import type { Shapes } from './readShapes';

const TRIANGLE: Shapes = {
  placed: [
    {
      matrix: IDENTITY,
      mesh: {
        positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 10]),
        corners: new Uint32Array([0, 1, 2]),
        groups: [{ filament: 1, start: 0, count: 1 }],
      },
    },
  ],
  bounds: { min: [0, 0, 0], max: [10, 10, 10] },
  triangleCount: 1,
};
const COLORS = new Map([[1, '#ff0000']]);
const view = () => <ModelView shapes={TRIANGLE} colors={COLORS} label="Lamp in 3D" />;

/** Stands in for the graphics card, which jsdom doesn't have: remembers what it was told. */
function fakeGraphics() {
  const uniforms: Record<string, number[]> = {};
  const draws: number[] = [];
  const known: Record<string, unknown> = {
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform2f: (name: string, ...values: number[]) => (uniforms[name] = values),
    uniform4f: (name: string, ...values: number[]) => (uniforms[name] = values),
    uniform3fv: (name: string, values: number[]) => (uniforms[name] = values),
    drawElements: (_mode: number, count: number) => draws.push(count),
    isContextLost: () => false,
  };
  const gl = new Proxy({}, { get: (_target, name: string) => known[name] ?? (() => ({})) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((draw) => {
    draw(0);
    return 1;
  });
  return { uniforms, draws };
}

it('says so in a browser that can’t draw in 3D', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(view());
  expect(screen.getByText('This browser can’t show models in 3D.')).toBeInTheDocument();
});

it('draws each filament in its color, and in a new one right away', () => {
  const { uniforms, draws } = fakeGraphics();
  const { rerender } = render(view());
  expect(uniforms.color).toEqual([1, 0, 0]);
  const before = draws.length;
  rerender(<ModelView shapes={TRIANGLE} colors={new Map([[1, '#0000ff']])} label="Lamp in 3D" />);
  expect(uniforms.color).toEqual([0, 0, 1]);
  expect(draws.length).toBeGreaterThan(before);
});

it('turns by dragging and with the arrow keys, and zooms with the buttons and keys', () => {
  const { uniforms } = fakeGraphics();
  render(view());
  const model = screen.getByRole('img', { name: /Lamp in 3D/ });
  model.setPointerCapture = vi.fn();
  const [turn] = uniforms.angles;
  const [zoom] = uniforms.view;

  fireEvent.pointerDown(model, { pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(model, { pointerId: 1, clientX: 75, clientY: 0 });
  fireEvent.pointerUp(model, { pointerId: 1 });
  expect(uniforms.angles[0]).toBeCloseTo(turn - 0.5);

  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
  expect(uniforms.view[0]).toBeCloseTo(zoom * 1.3);

  fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));
  expect(uniforms.angles[0]).toBeCloseTo(turn);
  expect(uniforms.view[0]).toBeCloseTo(zoom);

  fireEvent.keyDown(model, { key: 'ArrowRight' });
  fireEvent.keyDown(model, { key: '-' });
  expect(uniforms.angles[0]).toBeGreaterThan(turn);
  expect(uniforms.view[0]).toBeCloseTo(zoom / 1.3);
});

it('zooms with two fingers', () => {
  const { uniforms } = fakeGraphics();
  render(view());
  const model = screen.getByRole('img', { name: /Lamp in 3D/ });
  model.setPointerCapture = vi.fn();
  Object.defineProperty(model, 'clientHeight', { value: 400 });
  const [zoom] = uniforms.view;
  fireEvent.pointerDown(model, { pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerDown(model, { pointerId: 2, clientX: 100, clientY: 0 });
  fireEvent.pointerMove(model, { pointerId: 2, clientX: 200, clientY: 0 });
  expect(uniforms.view[0]).toBeCloseTo(zoom * 2);
});

it('keeps the model the right way up and in sight', () => {
  expect(limited({ ...START, tilt: 9, zoom: 99, moveX: 99 })).toMatchObject({
    tilt: Math.PI / 2,
    zoom: 12,
    moveX: 12,
  });
});
