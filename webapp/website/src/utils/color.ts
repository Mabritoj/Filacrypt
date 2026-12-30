/**
 * A color as the eye sees it (OKLab), with two adjustments for plastic: dark
 * colors are pulled together, because dark filaments look alike, and a
 * difference in tint counts for more than one in lightness.
 */
function perceived(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((value) => (value > 0.04045 ? ((value + 0.055) / 1.055) ** 2.4 : value / 12.92));
  // https://bottosson.github.io/posts/oklab/
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  // The toe from https://bottosson.github.io/posts/colorpicker/
  const k1 = 0.206;
  const k2 = 0.03;
  const k3 = (1 + k1) / (1 + k2);
  const toe = k3 * lightness - k1;
  return [
    50 * (toe + Math.sqrt(toe ** 2 + 4 * k2 * k3 * lightness)),
    TINT * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    TINT * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}

/** How much a tint counts, next to 0 to 100 for black to white. */
const TINT = 450;

/** How different two `#rrggbb` colors look: 0 for the same, 100 for black and white. */
export function colorDistance(a: string, b: string): number {
  const [x, y] = [perceived(a), perceived(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Up to here, someone may well accept one filament for the other. */
export const CLOSE_COLOR = 24;

/** Several shades for one name where the eye calls a wide range the same. */
const NAMED: [name: string, ...shades: string[]][] = [
  ['Black', '#000000', '#17171a', '#26272f'],
  ['Gray', '#4a4a4d', '#6e6e72', '#8c8c90', '#a8a8ac'],
  ['Light gray', '#c8c8cc'],
  ['White', '#f2f2f0', '#ffffff'],
  ['Beige', '#ece0c8', '#d6c3a0'],
  ['Brown', '#3b2314', '#6b4226', '#8a5a34'],
  ['Red', '#7a1518', '#c22f2f', '#ff2020'],
  ['Orange', '#e8621d', '#ff8c1a', '#fe6e31'],
  ['Yellow', '#f5c400', '#ffe838', '#c9962f'],
  ['Lime', '#a6d608'],
  ['Green', '#12301c', '#1f6b35', '#35a853', '#6fcf6f', '#00e000'],
  ['Teal', '#0f6b6b', '#1fb5a8'],
  ['Light blue', '#8ec9f0', '#4fb3e8'],
  ['Blue', '#101c3d', '#1f3f9e', '#2f78c4', '#2020ff'],
  ['Purple', '#3c1f6b', '#7a3fb5', '#b08ae0'],
  ['Pink', '#f0a0c0', '#e84fa0', '#c81e78'],
];

/** What people would call a color: "Black", "Light blue". */
export function colorName(hex: string): string {
  const nearest = NAMED.map(([name, ...shades]) => ({
    name,
    distance: Math.min(...shades.map((shade) => colorDistance(hex, shade))),
  })).sort((a, b) => a.distance - b.distance)[0];
  return nearest.name;
}
