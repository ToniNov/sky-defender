/**
 * Испытание дня на сервере: какой сейчас день и какие дни хранить. Чистые функции — проверяются тестом.
 * Игра считает день так же (src/challenge.ts): по UTC, строкой '2026-12-22'.
 */

/** Сколько дней хранить таблицы испытаний; старые удаляются при записи результата. */
export const DAILY_KEEP_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** День испытания по UTC для момента ms. */
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Самый старый день, который ещё храним. */
export const oldestKeptDay = (now: number) => utcDay(now - (DAILY_KEEP_DAYS - 1) * DAY_MS);

/** Тело POST /api/run: { daily: true } — партия испытания дня; пусто или что угодно другое — обычная. */
export function isDailyRun(body: unknown): boolean {
  return typeof body === 'object' && body !== null && (body as { daily?: unknown }).daily === true;
}
