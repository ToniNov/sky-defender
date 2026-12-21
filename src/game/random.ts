/**
 * Случайные числа с зерном — для испытания дня: одно зерно → одна и та же последовательность у всех игроков.
 * Без Pixi и без состояния модуля: генератор — обычная функция, как Math.random.
 */

/** Источник случайных чисел от 0 (включительно) до 1 (не включительно). */
export type Rng = () => number;

/** Генератор Mulberry32: быстрый, 32 бита состояния, для игры хватает с запасом. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Зерно из строки (FNV-1a): у одной и той же строки — всегда одно и то же число. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
