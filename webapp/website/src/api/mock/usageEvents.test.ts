import { describe, expect, it } from 'vitest';
import { mockSpools } from './spools';
import { mockUsageEvents } from './usageEvents';

describe('mockUsageEvents', () => {
  it('adds up, from the full spool to what is left on it now', () => {
    const spool = mockSpools.find((s) => s.id === mockUsageEvents[0].spoolId);

    expect(mockUsageEvents[0].remainingWeightG).toBe(spool?.netWeightG);
    expect(mockUsageEvents.at(-1)?.remainingWeightG).toBe(spool?.remainingWeightG);
    mockUsageEvents.slice(1).forEach((event, index) => {
      const before = mockUsageEvents[index].remainingWeightG ?? 0;
      expect(before - (event.usedWeightG ?? 0)).toBe(event.remainingWeightG);
    });
  });
});
