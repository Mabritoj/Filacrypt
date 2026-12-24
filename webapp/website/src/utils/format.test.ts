import { describe, expect, it } from 'vitest';
import {
  formatCalendarDate,
  formatDay,
  formatHours,
  formatRelativeTime,
  humanizeEnum,
} from './format';

describe('humanizeEnum', () => {
  it('title-cases snake_case values', () => {
    expect(humanizeEnum('contains_carbon_fiber')).toBe('Contains Carbon Fiber');
    expect(humanizeEnum('in_use')).toBe('In Use');
  });

  it('leaves a single word capitalized', () => {
    expect(humanizeEnum('matte')).toBe('Matte');
  });
});

describe('formatCalendarDate', () => {
  it('shows the day that was picked, whatever the time zone', () => {
    // Midnight UTC is still Nov 19 anywhere in the Americas.
    expect(formatCalendarDate('2025-11-20T00:00:00.000Z')).toBe('Nov 20, 2025');
    expect(formatCalendarDate('2025-11-20')).toBe('Nov 20, 2025');
  });
});

describe('formatDay', () => {
  const now = new Date(2026, 11, 23, 18);

  it('is as short as it can be', () => {
    expect(formatDay(new Date(2026, 11, 23, 9).toISOString(), now)).toBe('Today');
    expect(formatDay(new Date(2026, 11, 14, 9).toISOString(), now)).toBe('Dec 14');
    expect(formatDay(new Date(2025, 11, 14, 9).toISOString(), now)).toBe('Dec 14, 2025');
  });
});

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-01-10T12:00:00Z');

  it('says "Never" for a missing time', () => {
    expect(formatRelativeTime(undefined, now)).toBe('Never');
  });

  it('rounds to hours, then days', () => {
    expect(formatRelativeTime('2026-01-10T11:45:00Z', now)).toBe('Just now');
    expect(formatRelativeTime('2026-01-10T11:00:00Z', now)).toBe('1 hour ago');
    expect(formatRelativeTime('2026-01-10T07:00:00Z', now)).toBe('5 hours ago');
    expect(formatRelativeTime('2026-01-09T12:00:00Z', now)).toBe('1 day ago');
    expect(formatRelativeTime('2026-01-01T12:00:00Z', now)).toBe('9 days ago');
  });
});

describe('formatHours', () => {
  it('shows whole hours plainly and the rest to one decimal', () => {
    expect(formatHours(240)).toBe('4 h');
    expect(formatHours(90)).toBe('1.5 h');
  });
});
