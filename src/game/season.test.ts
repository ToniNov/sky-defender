import { describe, expect, it } from 'vitest';
import { isNewYear, skinOnSale, skinShown } from './season';

const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe('новогоднее событие', () => {
  it('идёт с 20 декабря по 10 января включительно, через смену года', () => {
    expect(isNewYear(day(2026, 12, 19, 23))).toBe(false);
    expect(isNewYear(day(2026, 12, 20, 0))).toBe(true);
    expect(isNewYear(day(2026, 12, 31))).toBe(true);
    expect(isNewYear(day(2027, 1, 1))).toBe(true);
    expect(isNewYear(day(2027, 1, 10, 23))).toBe(true);
    expect(isNewYear(day(2027, 1, 11, 0))).toBe(false);
    expect(isNewYear(day(2027, 7, 1))).toBe(false);
  });

  it('праздничный скин: в праздники виден и доступен, потом — только у тех, кто взял', () => {
    expect(skinShown('frost', ['classic'], true)).toBe(true);
    expect(skinOnSale('frost', true)).toBe(true);
    expect(skinShown('frost', ['classic'], false)).toBe(false);
    expect(skinOnSale('frost', false)).toBe(false);
    expect(skinShown('frost', ['classic', 'frost'], false)).toBe(true);
  });

  it('обычные скины не зависят от праздников', () => {
    expect(skinShown('delta', ['classic'], false)).toBe(true);
    expect(skinOnSale('delta', false)).toBe(true);
  });
});
