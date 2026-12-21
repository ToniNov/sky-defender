import { expect, test, type Page } from '@playwright/test';
import { NEW_YEAR } from '../src/game/balance.ts';
import { SAVE_VERSION } from '../src/progress.ts';
import { pickUp, snapshot, startGame } from './helpers.ts';

// Праздники решаются по дате: тест сам ставит день, чтобы не зависеть от того, когда его запускают
const HOLIDAY = new Date(2026, 11, 25, 12);
const SUMMER = new Date(2027, 6, 1, 12);

/** Открыть меню в заданный день; save — сохранение до первого захода. */
async function openOn(page: Page, day: Date, save: Record<string, unknown> = {}) {
  await page.clock.setFixedTime(day); // только Date: таймеры и кадры идут как обычно
  await page.route(/telegram\.org|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript((json) => {
    if (!localStorage.getItem('progress')) localStorage.setItem('progress', json);
  }, JSON.stringify({ v: SAVE_VERSION, best: 0, coins: 0, t: 1, ...save }));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Взлететь' })).toBeVisible();
}

async function openSkins(page: Page) {
  await page.getByRole('button', { name: 'Ангар' }).click();
  await page.getByRole('tab', { name: 'Скины' }).click();
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('progress')!));

test('в праздники: поздравление, снег и бесплатный скин «Мороз», который остаётся', async ({ page }) => {
  await openOn(page, HOLIDAY);
  await expect(page.getByText(/С Новым годом/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__world?.snapshot().snowflakes ?? 0)).toBeGreaterThan(0);

  await openSkins(page);
  await page.getByRole('button', { name: 'Взять скин: Мороз бесплатно' }).click();
  expect((await saved(page)).skins).toEqual({ owned: ['classic', 'frost'], selected: 'frost' });
});

test('после праздников: ни поздравления, ни снега, «Мороз» только у тех, кто взял', async ({ page }) => {
  await openOn(page, SUMMER);
  await expect(page.getByText(/С Новым годом/)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__world?.snapshot().festive)).toBe(false);
  expect((await page.evaluate(() => window.__world!.snapshot())).snowflakes).toBe(0);
  await openSkins(page);
  await expect(page.getByText('Мороз')).toHaveCount(0);
});

test('после праздников взятый «Мороз» остаётся в ангаре', async ({ page }) => {
  await openOn(page, SUMMER, { skins: { owned: ['classic', 'frost'], selected: 'frost' } });
  await openSkins(page);
  await expect(page.getByText('Мороз')).toBeVisible();
  await expect(page.getByText('Выбран')).toBeVisible();
});

test('подарок даёт монеты', async ({ page }) => {
  await startGame(page);
  const before = (await snapshot(page)).coins;
  await pickUp(page, 'gift');
  expect((await snapshot(page)).coins).toBe(before + NEW_YEAR.giftCoins);
});

test('снег включается и выключается вместе с праздниками', async ({ page }) => {
  await startGame(page);
  await page.evaluate(() => window.__world!.setFestive(false));
  expect((await snapshot(page)).snowflakes).toBe(0);
  await page.evaluate(() => window.__world!.setFestive(true));
  expect((await snapshot(page)).snowflakes).toBeGreaterThan(0);
});
