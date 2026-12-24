/**
 * Turns a snake_case enum value into display text: `contains_carbon_fiber`
 * → "Contains Carbon Fiber", `in_use` → "In Use".
 */
export function humanizeEnum(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

/** "Just now", "5 hours ago", "108 days ago" -- or "Never" when there's no date. */
export function formatRelativeTime(iso?: string, now: number = Date.now()): string {
  if (!iso) return 'Never';
  const hours = Math.round((now - new Date(iso).getTime()) / (1000 * 60 * 60));
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * A calendar date someone picked, such as when a spool was bought: "Nov 20,
 * 2025". These are stored as midnight UTC, so they're read back in UTC too --
 * in local time, anywhere west of it would show the day before.
 */
export function formatCalendarDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The day something happened, as short as it can be: "Today", "Dec 14", "Dec 14, 2025". */
export function formatDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return 'Today';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** Minutes as hours: "4 h", "1.5 h". */
export function formatHours(minutes: number): string {
  return `${Math.round((minutes / 60) * 10) / 10} h`;
}
