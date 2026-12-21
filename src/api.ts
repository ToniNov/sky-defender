/**
 * Запросы к серверу игры (worker/). Адрес — VITE_API_URL при сборке; без него таблицы лидеров нет.
 * Любая ошибка сети или сервера → null: игра работает и без сервера.
 */
import { initData } from './telegram';

const API_URL: string = import.meta.env.VITE_API_URL ?? '';
const TIMEOUT_MS = 5000;

/** Сервер настроен — можно показывать таблицу лидеров. */
export const apiEnabled = API_URL !== '';
/** Можно отправлять очки: нужна подпись Telegram, вне Telegram её нет. */
export const canSubmit = apiEnabled && initData !== '';

export interface LeaderEntry {
  name: string;
  score: number;
}

export interface FriendEntry extends LeaderEntry {
  /** Строка самого игрока. */
  me: boolean;
}

export interface Leaderboard {
  top: LeaderEntry[];
  /** Своё место; null — ещё не играл или открыто вне Telegram. */
  me: { rank: number; score: number } | null;
  /** Таблица среди друзей вместе с самим игроком; null — открыто вне Telegram. */
  friends: FriendEntry[] | null;
}

/** Таблица испытания дня: сегодняшний день (UTC) и топ; me — своё место, если уже играл сегодня. */
export interface DailyBoard {
  day: string;
  top: LeaderEntry[];
  me: { rank: number; score: number } | null;
}

/** Ответ на отправку очков: рекорд и место; daily — лучший результат и место в испытании дня (только для его партий). */
export interface SubmitResult {
  best: number;
  rank: number;
  daily: { best: number; rank: number } | null;
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const rankOf = (v: unknown) => {
  const r = v as { rank?: unknown; score?: unknown } | null | undefined;
  return r && isInt(r.rank) && isInt(r.score) ? { rank: r.rank, score: r.score } : null;
};

const isEntry = (e: unknown): e is LeaderEntry =>
  typeof e === 'object' && e !== null && typeof (e as LeaderEntry).name === 'string' && isInt((e as LeaderEntry).score);

/** Проверить ответ /api/leaderboard; null — ответ не той формы. */
export function parseLeaderboard(data: unknown): Leaderboard | null {
  if (typeof data !== 'object' || data === null) return null;
  const { top, me, friends } = data as { top?: unknown; me?: unknown; friends?: unknown };
  if (!Array.isArray(top)) return null;
  const mine = me as { rank?: unknown; score?: unknown } | null | undefined;
  const okMe = mine && isInt(mine.rank) && isInt(mine.score) ? { rank: mine.rank, score: mine.score } : null;
  const okFriends = Array.isArray(friends)
    ? friends.filter(isEntry).map((e) => ({ name: e.name, score: e.score, me: (e as Partial<FriendEntry>).me === true }))
    : null;
  return { top: top.filter(isEntry), me: okMe, friends: okFriends };
}

/** Проверить ответ /api/score; null — ответ не той формы. Старый сервер без daily — daily: null. */
export function parseSubmit(data: unknown): SubmitResult | null {
  if (typeof data !== 'object' || data === null) return null;
  const { best, rank, daily } = data as { best?: unknown; rank?: unknown; daily?: unknown };
  if (!isInt(best) || !isInt(rank)) return null;
  const d = daily as { best?: unknown; rank?: unknown } | null | undefined;
  return { best, rank, daily: d && isInt(d.best) && isInt(d.rank) ? { best: d.best, rank: d.rank } : null };
}

/** Проверить ответ /api/daily; null — ответ не той формы. */
export function parseDailyBoard(data: unknown): DailyBoard | null {
  if (typeof data !== 'object' || data === null) return null;
  const { day, top, me } = data as { day?: unknown; top?: unknown; me?: unknown };
  if (typeof day !== 'string' || !Array.isArray(top)) return null;
  return { day, top: top.filter(isEntry), me: rankOf(me) };
}

export async function fetchDailyBoard(): Promise<DailyBoard | null> {
  return parseDailyBoard(await request('/api/daily'));
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  if (!apiEnabled) return null;
  const headers = new Headers(init.headers);
  if (initData) headers.set('Authorization', `tma ${initData}`);
  try {
    const res = await fetch(`${API_URL}${path}`, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export async function fetchLeaderboard(): Promise<Leaderboard | null> {
  return parseLeaderboard(await request('/api/leaderboard'));
}

/** Проверить ответ /api/share; null — ответ не той формы. */
export function parseShare(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const { id } = data as { id?: unknown };
  return typeof id === 'string' && id !== '' ? id : null;
}

/** Попросить сервер подготовить сообщение с результатом; вернёт id для shareMessage. */
export async function prepareShare(score: number): Promise<string | null> {
  if (!canSubmit) return null;
  const body = JSON.stringify({ score });
  return parseShare(await request('/api/share', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }));
}

export interface Referrals {
  /** Ссылка-приглашение; null — на сервере не настроен адрес мини-аппа. */
  link: string | null;
  /** Сколько друзей пришло по ссылке и сыграло. */
  invited: number;
  /** За скольких из них ещё не забрана награда. */
  unclaimed: number;
}

/** Проверить ответ /api/referrals; null — ответ не той формы. */
export function parseReferrals(data: unknown): Referrals | null {
  if (typeof data !== 'object' || data === null) return null;
  const { link, invited, unclaimed } = data as { link?: unknown; invited?: unknown; unclaimed?: unknown };
  if (!isInt(invited) || !isInt(unclaimed) || unclaimed < 0 || unclaimed > invited) return null;
  return { link: typeof link === 'string' && link !== '' ? link : null, invited, unclaimed };
}

/** Проверить ответ /api/referrals/claim: за скольких друзей выдать награду; null — ответ не той формы. */
export function parseClaim(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) return null;
  const { claimed } = data as { claimed?: unknown };
  return isInt(claimed) && claimed >= 0 ? claimed : null;
}

export async function fetchReferrals(): Promise<Referrals | null> {
  if (!canSubmit) return null;
  return parseReferrals(await request('/api/referrals'));
}

/** Забрать награду за пришедших друзей. Сервер отдаёт каждого друга один раз — монеты начисляет игра. */
export async function claimReferrals(): Promise<number | null> {
  if (!canSubmit) return null;
  return parseClaim(await request('/api/referrals/claim', { method: 'POST' }));
}

export interface ErrorReport {
  message: string;
  stack: string;
  version: string;
  platform: string;
}

/** Отправить ошибку на сервер. Без подписи: ошибки бывают и вне Telegram. */
export async function sendErrorReport(report: ErrorReport): Promise<void> {
  const body = JSON.stringify(report);
  await request('/api/errors', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
}

/** Событие аналитики: запуск игры или конец партии (см. analytics.ts). */
export type AnalyticsEvent =
  | { type: 'launch'; device: string; version: string; platform: string }
  | {
      type: 'run';
      device: string;
      version: string;
      platform: string;
      score: number;
      wave: number;
      seconds: number;
      cause: string;
      /** Оружие в момент гибели: вид и уровень. */
      weapon: string;
      weaponLevel: number;
      /** С чем вылетел из ангара и с чем провёл больше всего времени. */
      startWeapon: string;
      mainWeapon: string;
    };

/** Отправить событие аналитики. Без подписи: игра открывается и вне Telegram, а Telegram-id тут не нужен. */
export async function sendEvent(event: AnalyticsEvent): Promise<void> {
  const body = JSON.stringify(event);
  await request('/api/events', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
}

// Начало партии и её результат уходят строго по очереди: иначе при быстром «Ещё раз»
// старт новой партии может обогнать результат прежней, и сервер его не примет
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task);
  queue = next;
  return next;
}

/**
 * Партия началась: сервер засекает время, чтобы потом проверить, можно ли набрать столько очков.
 * daily — испытание дня: результат пойдёт ещё и в таблицу дня.
 */
export function startRun(daily = false): Promise<unknown> {
  if (!canSubmit) return Promise.resolve(null);
  const body = JSON.stringify({ daily });
  return inOrder(() => request('/api/run', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } }));
}

/** Отправить очки партии. Сервер примет их один раз и только если их можно набрать за время с startRun. */
export function submitScore(score: number): Promise<SubmitResult | null> {
  if (!canSubmit) return Promise.resolve(null);
  const body = JSON.stringify({ score });
  return inOrder(async () =>
    parseSubmit(await request('/api/score', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })),
  );
}
