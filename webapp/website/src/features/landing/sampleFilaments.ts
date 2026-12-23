export interface SampleFilament {
  name: string;
  /** Approximate on-screen color; sample data, like a spool's own `colorHex`. */
  colorHex: string;
}

/** Example spools for the landing page. The first one is shown on load. */
export const SAMPLE_FILAMENTS: [SampleFilament, ...SampleFilament[]] = [
  { name: 'Viva La Bronze', colorHex: '#cf9161' },
  { name: 'Galaxy Black', colorHex: '#2b2a30' },
  { name: 'Azure Blue', colorHex: '#3f7fc4' },
  { name: 'Lipstick Red', colorHex: '#b8323a' },
];

export const SAMPLE_NET_WEIGHT_G = 1000;

/** Edge-on spools on the shelf above the final call to action. */
export const SHELF_SPOOLS: { colorHex: string; percent: number }[] = [
  { colorHex: '#cf9161', percent: 69 },
  { colorHex: '#2b2a30', percent: 87 },
  { colorHex: '#3f7fc4', percent: 46 },
  { colorHex: '#ece8e2', percent: 81 },
  { colorHex: '#b8323a', percent: 29 },
  { colorHex: '#d9a83a', percent: 63 },
  { colorHex: '#5d8a56', percent: 88 },
  { colorHex: '#8d8a86', percent: 54 },
  { colorHex: '#cf9161', percent: 23 },
  { colorHex: '#2f4a7a', percent: 75 },
  { colorHex: '#e07a33', percent: 58 },
  { colorHex: '#2b2a30', percent: 38 },
  { colorHex: '#7a5a96', percent: 83 },
  { colorHex: '#ece8e2', percent: 50 },
  { colorHex: '#3b8f8c', percent: 67 },
  { colorHex: '#b8323a', percent: 85 },
  { colorHex: '#d9a83a', percent: 33 },
  { colorHex: '#cf9161', percent: 90 },
];
