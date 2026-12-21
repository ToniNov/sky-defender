import { expect, test } from '@playwright/test';
import pkg from '../package.json' with { type: 'json' };

test('«Об игре»: версия, политика конфиденциальности, возврат в настройки', async ({ page }) => {
  await page.route(/telegram\.org|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('button', { name: 'Об игре' }).click();

  await expect(page.getByText(`v${pkg.version}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Канал игры' })).toHaveCount(0); // канала пока нет

  // Вне Telegram политика открывается в новой вкладке
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Политика конфиденциальности' }).click();
  const privacy = await popup;
  await expect(privacy).toHaveTitle(/Политика конфиденциальности/);
  await privacy.close();

  // «Назад» и Esc ведут обратно: «Об игре» → настройки → меню
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page.getByRole('switch', { name: 'Звуки' })).toBeVisible();
  await page.getByRole('button', { name: 'Об игре' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('switch', { name: 'Звуки' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Взлететь' })).toBeVisible();
});
