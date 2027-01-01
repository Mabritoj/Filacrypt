import { vi } from 'vitest';

const hexOf = (values: number[]) =>
  values
    .map((value) =>
      Math.round(value * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

/** Stands in for the graphics card, which jsdom doesn't have: remembers what it was told. */
export function fakeGraphics() {
  const uniforms: Record<string, number[]> = {};
  const draws: number[] = [];
  /** `rrggbb` of everything that was drawn, in order. */
  const colors: string[] = [];
  const known: Record<string, unknown> = {
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform2f: (name: string, ...values: number[]) => (uniforms[name] = values),
    uniform4f: (name: string, ...values: number[]) => (uniforms[name] = values),
    uniform3fv: (name: string, values: number[]) => {
      uniforms[name] = values;
      if (name === 'color') colors.push(hexOf(values));
    },
    drawElements: (_mode: number, count: number) => draws.push(count),
    isContextLost: () => false,
    getExtension: () => null,
  };
  const gl = new Proxy({}, { get: (_target, name: string) => known[name] ?? (() => ({})) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl as never);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    () => `data:image/png;base64,${colors.length}`,
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((draw) => {
    draw(0);
    return 1;
  });
  return { uniforms, draws, colors };
}
