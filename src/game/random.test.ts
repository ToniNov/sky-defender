import { describe, expect, it } from 'vitest';
import { seededRng, seedOf } from './random';
import { planWave } from './waves';

const take = (rng: () => number, n: number) => Array.from({ length: n }, rng);

describe('случайности с зерном', () => {
  it('одно зерно — одна последовательность, другое — другая', () => {
    expect(take(seededRng(42), 20)).toEqual(take(seededRng(42), 20));
    expect(take(seededRng(42), 20)).not.toEqual(take(seededRng(43), 20));
  });

  it('числа от 0 до 1 и без явного перекоса', () => {
    const xs = take(seededRng(7), 10_000);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean).toBeCloseTo(0.5, 1);
  });

  it('зерно из строки стабильно и различает дни', () => {
    expect(seedOf('2026-12-22')).toBe(seedOf('2026-12-22'));
    expect(seedOf('2026-12-22')).not.toBe(seedOf('2026-12-23'));
  });

  it('с одним зерном план волн одинаковый у всех', () => {
    const plan = (seed: number) => {
      const rng = seededRng(seed);
      return [1, 2, 3, 4, 6, 7].map((n) => planWave(n, rng));
    };
    expect(plan(seedOf('2026-12-22'))).toEqual(plan(seedOf('2026-12-22')));
    expect(plan(seedOf('2026-12-22'))).not.toEqual(plan(seedOf('2026-12-23')));
  });
});
