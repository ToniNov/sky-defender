import { describe, expect, it } from 'vitest';
import { DAILY_KEEP_DAYS, isDailyRun, oldestKeptDay, utcDay } from './daily';

describe('испытание дня на сервере', () => {
  it('день — по UTC', () => {
    expect(utcDay(Date.parse('2026-12-22T23:59:59Z'))).toBe('2026-12-22');
    expect(utcDay(Date.parse('2026-12-22T23:30:00-03:00'))).toBe('2026-12-23');
  });

  it(`храним ${DAILY_KEEP_DAYS} дней, включая сегодняшний`, () => {
    expect(oldestKeptDay(Date.parse('2026-12-31T12:00:00Z'))).toBe('2026-12-02');
  });

  it('испытание — только при { daily: true }', () => {
    expect(isDailyRun({ daily: true })).toBe(true);
    expect(isDailyRun({ daily: 'yes' })).toBe(false);
    expect(isDailyRun({})).toBe(false);
    expect(isDailyRun(null)).toBe(false);
  });
});
