import type { SkinName } from './balance';
import { skinSvg } from './skins';

/**
 * Адреса картинок кораблей src/assets/ships/*.png — без Pixi, чтобы меню и ангар
 * не тянули движок в главный чанк (сама сцена грузится лениво, см. GameStage.tsx).
 */
const FILES = import.meta.glob<string>('../assets/ships/*.png', { eager: true, query: '?url', import: 'default' });
export const shipFileUrl = (file: string): string | undefined => FILES[`../assets/ships/${file}.png`];

/** Картинка скина для <img> в меню и ангаре: нарисованная, а если её нет — векторная. */
export const skinImage = (skin: SkinName) =>
  shipFileUrl(`player-${skin}`) ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(skinSvg(skin))}`;
