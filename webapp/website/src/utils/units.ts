export type WeightUnit = 'g' | 'kg';
export type TemperatureUnit = 'C' | 'F';
export type LengthUnit = 'm' | 'ft';

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export function formatWeight(grams: number, unit: WeightUnit): string {
  if (unit === 'kg') return `${(grams / 1000).toFixed(2)} kg`;
  return `${Math.round(grams)} g`;
}

/** A weight down to the gram, for a difference or a scale that moves by one: "42 g", "0.042 kg". */
export function formatExactWeight(grams: number, unit: WeightUnit): string {
  if (unit === 'kg') return `${(grams / 1000).toFixed(3)} kg`;
  return `${Math.round(grams)} g`;
}

/** What a print used. Never "0 g" for a little. */
export function formatUsedWeight(grams: number, unit: WeightUnit): string {
  if (grams > 0 && grams < 0.5) return `<${formatExactWeight(1, unit)}`;
  return formatExactWeight(grams, unit);
}

export function formatTemperature(celsius: number, unit: TemperatureUnit): string {
  if (unit === 'F') return `${Math.round((celsius * 9) / 5 + 32)} °F`;
  return `${Math.round(celsius)} °C`;
}

/** A range such as a nozzle's, with the unit said once: "200–220 °C". */
export function formatTemperatureRange(
  minCelsius: number,
  maxCelsius: number,
  unit: TemperatureUnit,
): string {
  if (minCelsius === maxCelsius) return formatTemperature(minCelsius, unit);
  const min = formatTemperature(minCelsius, unit).split(' ')[0];
  return `${min}–${formatTemperature(maxCelsius, unit)}`;
}

export function formatLength(mm: number, unit: LengthUnit): string {
  const meters = mm / 1000;
  if (unit === 'ft') return `${Math.round(meters * 3.28084)} ft`;
  return `${Math.round(meters)} m`;
}

export function formatCurrency(cents: number, currency: string): string {
  const amount = (cents / 100).toFixed(2);
  const symbol = CURRENCY_SYMBOLS[currency];
  return symbol ? `${symbol}${amount}` : `${amount} ${currency}`;
}
