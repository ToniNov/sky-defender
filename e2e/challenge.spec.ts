import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_WEAPON } from '../src/game/balance.ts';
import { SAVE_VERSION } from '../src/progress.ts';
import { fakeTelegram, snapshot } from './helpers.ts';

const API = 'http://api.test'; // адрес API задан в playwright.config.ts

/** Меню с прокачанным сохранением: в испытании улучшения и стартовое оружие не должны действовать. */
async function open(page: Page, day = new Date('2026-12-22T12:00:00Z')) {
  await page.clock.setFixedTime(day); // день испытания — по дате; таймеры и кадры идут как обычно
  await page.route(/telegram\.org|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript((json) => {
    if (!localStorage.getItem('progress')) localStorage.setItem('progress', json);
  }, JSON.stringify({
    v: SAVE_VERSION,
    best: 0,
    coins: 0,
    t: 1,
    upgrades: { extraLife: 2, fireRate: 3, magnet: 1, startWeapon: 2 },
    weapons: { owned: ['gun', 'rocket'], selected: 'rocket' },
  }));
  await page.goto('/');
}

/** Начать испытание и сразу выключить спавн: план волны 6 берётся из того же потока случайностей. */
async function challengePlan(page: Page) {
  await page.getByRole('button', { name: /Испытание дня/ }).click();
  await page.waitForFunction(() => window.__world?.snapshot().alive);
  return page.evaluate(() => {
    const w = window.__world!;
    w.setAutoSpawn(false);
    w.startWave(6);
    w.setAutoSpawn(false);
    return w.snapshot().wavePlan;
  });
}

test('испытание: равные условия — без улучшений, стартовая пушка, есть зерно', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Испытание дня/ }).click();
  await page.waitForFunction(() => window.__world?.snapshot().alive);
  const s = await snapshot(page);
  expect(s.seed).not.toBeNull();
  expect(s.weapon).toEqual({ kind: DEFAULT_WEAPON, level: 1 });
  expect(Object.values(s.upgrades).every((v) => v === 0)).toBe(true);
  await expect(page.getByText('Испытание дня')).toBeVisible(); // подпись в HUD
});

test('обычная партия — с улучшениями и без зерна', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Взлететь' }).click();
  await page.waitForFunction(() => window.__world?.snapshot().alive);
  const s = await snapshot(page);
  expect(s.seed).toBeNull();
  expect(s.weapon.kind).toBe('rocket');
});

test('в один день волны испытания одинаковые, в другой — другие', async ({ page, browser }) => {
  await open(page);
  const first = await challengePlan(page);
  await page.reload();
  expect(await challengePlan(page)).toEqual(first);

  const other = await browser.newPage();
  await open(other, new Date('2026-12-23T12:00:00Z'));
  expect(await challengePlan(other)).not.toEqual(first);
  await other.close();
});

test('в Telegram: старт помечен испытанием, после партии — место за сегодня; «Ещё раз» — снова испытание', async ({ page }) => {
  await fakeTelegram(page);
  const runs: unknown[] = [];
  await page.route(/\/api\/(run|score)$/, async (r) => {
    if (r.request().method() === 'OPTIONS') {
      return r.fulfill({ headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
    }
    const path = new URL(r.request().url()).pathname;
    if (path === '/api/run') {
      runs.push(r.request().postDataJSON());
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { best: 500, rank: 40, daily: { best: 120, rank: 3 } } });
  });
  await open(page);
  await page.getByRole('button', { name: /Испытание дня/ }).click();
  await page.waitForFunction(() => window.__world?.snapshot().alive);
  await page.evaluate(() => window.__world!.crash());

  await expect(page.getByText('Место за сегодня: 3')).toBeVisible();
  await expect(page.getByText('Место в таблице лидеров: 40')).toBeVisible();
  await page.getByRole('button', { name: 'Ещё раз' }).click();
  await page.waitForFunction(() => window.__world?.snapshot().alive);
  expect((await snapshot(page)).seed).not.toBeNull();
  expect(runs).toEqual([{ daily: true }, { daily: true }]);
});

test('лидеры: вкладка «Сегодня» — таблица испытания дня', async ({ page }) => {
  await page.route(`${API}/api/leaderboard`, (r) => r.fulfill({ json: { top: [], me: null } }));
  await page.route(`${API}/api/daily`, (r) =>
    r.fulfill({
      json: {
        day: '2026-12-22',
        top: [
          { name: 'Мария', score: 640 },
          { name: 'Антон', score: 320 },
        ],
        me: { rank: 2, score: 320 },
      },
    }),
  );
  await open(page);
  await page.getByRole('button', { name: 'Лидеры' }).click();
  await page.getByRole('tab', { name: 'Сегодня' }).click();
  const rows = page.locator('.leader');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Мария');
  await expect(page.getByText('Твоё место сегодня: 2 · 320')).toBeVisible();
});
