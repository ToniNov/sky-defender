import { DEFAULT_WEAPON, NO_UPGRADES, type SkinName } from './game/balance';
import { seedOf } from './game/random';
import type { Loadout } from './game/World';

/**
 * Испытание дня: у всех игроков в один день одни и те же волны и выпадения (зерно от даты),
 * одинаковое снаряжение — без улучшений ангара и со стартовой пушкой. Скин — свой, он только внешний.
 * День — по UTC, чтобы он был общим для всех часовых поясов и совпадал с сервером.
 */

/** День испытания: '2026-12-22' по UTC. */
export const challengeDay = (now: Date = new Date()) => now.toISOString().slice(0, 10);

/** Снаряжение испытания: равные условия для всех. */
export const challengeLoadout = (skin: SkinName, day: string): Loadout => ({
  upgrades: NO_UPGRADES,
  skin,
  weapon: DEFAULT_WEAPON,
  seed: seedOf(`challenge:${day}`),
});
