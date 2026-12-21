import { FESTIVE_SKINS, NEW_YEAR, type SkinName } from './balance';

type Day = { month: number; day: number };
const key = ({ month, day }: Day) => month * 100 + day; // 12.20 → 1220: сравнение дней без года

/** Идут ли новогодние праздники (NEW_YEAR.from…to включительно, по местному времени; период может переходить через год). */
export function isNewYear(date: Date): boolean {
  const today = key({ month: date.getMonth() + 1, day: date.getDate() });
  const from = key(NEW_YEAR.from);
  const to = key(NEW_YEAR.to);
  return from <= to ? today >= from && today <= to : today >= from || today <= to;
}

/** Показывать ли скин в ангаре: обычные — всегда, праздничные — в праздники или если уже есть. */
export const skinShown = (skin: SkinName, owned: readonly SkinName[], festive: boolean) =>
  !FESTIVE_SKINS.includes(skin) || festive || owned.includes(skin);

/** Можно ли получить скин, которого ещё нет: праздничный — только в праздники. Монеты проверяются отдельно. */
export const skinOnSale = (skin: SkinName, festive: boolean) => !FESTIVE_SKINS.includes(skin) || festive;
