import { describe, expect, it } from 'vitest';
import { challengeDay, challengeLoadout } from './challenge';
import { DEFAULT_WEAPON, NO_UPGRADES } from './game/balance';

describe('испытание дня', () => {
  it('день — по UTC: в Москве уже 23-е, а испытание ещё 22-го', () => {
    expect(challengeDay(new Date('2026-12-22T23:30:00+03:00'))).toBe('2026-12-22');
    expect(challengeDay(new Date('2026-12-23T00:30:00Z'))).toBe('2026-12-23');
  });

  it('снаряжение без улучшений и со стартовой пушкой, скин — свой', () => {
    const l = challengeLoadout('frost', '2026-12-22');
    expect(l).toMatchObject({ upgrades: NO_UPGRADES, weapon: DEFAULT_WEAPON, skin: 'frost' });
  });

  it('зерно зависит только от дня', () => {
    expect(challengeLoadout('classic', '2026-12-22').seed).toBe(challengeLoadout('night', '2026-12-22').seed);
    expect(challengeLoadout('classic', '2026-12-22').seed).not.toBe(challengeLoadout('classic', '2026-12-23').seed);
  });
});
