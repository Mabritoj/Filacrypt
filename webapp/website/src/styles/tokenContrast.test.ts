// @vitest-environment node -- reads tokens.css from disk; no DOM needed.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const CSS = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

function themeTokens(theme: 'dark' | 'light'): Map<string, string> {
  const start = CSS.indexOf(`[data-theme='${theme}'] {`);
  const block = CSS.slice(start, CSS.indexOf('\n}', start));
  return new Map([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Text at any size, and the grounds it's set on in the app. */
const TEXT_PAIRS: [text: string, ground: string][] = [
  ...['text', 'text-muted', 'text-muted-2', 'brand', 'warning', 'success', 'destructive'].flatMap(
    (text): [string, string][] => [
      [text, 'bg'],
      [text, 'surface'],
      [text, 'surface-alt'],
    ],
  ),
  ['text-subtle', 'bg'], // placeholders
  ['text-subtle', 'surface'], // the inventory search box
  ['text', 'chip'],
  ['text-muted', 'chip'],
  ['text-muted-2', 'chip'],
  ['text', 'accent-tint-bg'],
  ['text-muted', 'accent-tint-bg'],
  ['brand', 'accent-tint-bg'],
  ['warning', 'warning-bg'],
  ['text', 'warning-bg'],
  ['success', 'success-bg'],
  ['destructive', 'destructive-bg'],
  ['brand-ink', 'brand-fill'],
  ['brand-ink', 'brand-fill-hover'],
  ['chat-ink', 'chat'],
  ['chat-ink', 'chat-hover'],
  ['text', 'chat-tint-bg'],
  ['text-muted-2', 'chat-tint-bg'],
];

describe.each([
  { theme: 'dark', minSurfaceStep: 1.3 },
  // Steps between light tones are easier to see than steps between dark ones.
  { theme: 'light', minSurfaceStep: 1.15 },
] as const)('$theme theme contrast', ({ theme, minSurfaceStep }) => {
  const tokens = themeTokens(theme);
  const ratio = (a: string, b: string) => {
    const [first, second] = [a, b].map((name) => {
      const value = tokens.get(`color-${name}`);
      if (!value) throw new Error(`--color-${name} is not a solid hex in the ${theme} theme`);
      return value;
    });
    return contrast(first, second);
  };

  test.each(TEXT_PAIRS)('%s is readable on %s', (text, ground) => {
    expect(ratio(text, ground)).toBeGreaterThanOrEqual(4.5);
  });

  test('a card stands apart from the page', () => {
    expect(ratio('surface', 'bg')).toBeGreaterThanOrEqual(minSurfaceStep);
  });

  test.each(['bg', 'surface'])('control borders are visible on %s', (ground) => {
    expect(ratio('border-strong', ground)).toBeGreaterThanOrEqual(3);
  });
});
