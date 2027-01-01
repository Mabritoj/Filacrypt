/** Days and times as they are where the person is. */

const parts = (moment: Date, timeZone: string) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone,
      hourCycle: 'h23',
      weekday: 'long',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(moment)
      .map(({ type, value }) => [type, value]),
  );

/** "2026-12-28 17:02" */
export function localTime(moment: string, timeZone: string): string {
  const { year, month, day, hour, minute } = parts(new Date(moment), timeZone);
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

/** "2026-12-28", which sorts and compares as text. */
export const localDay = (moment: string, timeZone: string) => localTime(moment, timeZone).slice(0, 10);

/** "Monday, 2026-12-28" */
export function today(now: Date, timeZone: string): string {
  return `${parts(now, timeZone).weekday}, ${localDay(now.toISOString(), timeZone)}`;
}
