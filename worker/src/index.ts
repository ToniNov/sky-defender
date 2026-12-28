/**
 * API игры на Cloudflare Workers + D1.
 * Игрок подтверждается заголовком `Authorization: tma <initData>` — подпись проверяет verifyInitData.
 *
 *   GET  /api/health       — жив ли сервер
 *   GET  /api/leaderboard  — топ игроков; с заголовком Authorization ещё своё место и таблица среди друзей
 *   GET  /api/daily        — испытание дня: { day, top }; с Authorization ещё своё место
 *   POST /api/run          — партия началась: сервер запоминает время старта; { daily: true } — испытание дня
 *   POST /api/score        — { score } после партии; принимается, если столько можно набрать за время партии.
 *                            Для испытания дня ещё попадает в таблицу дня: ответ { best, rank, daily: { best, rank } }
 *   POST /api/share       — { score } → { id } подготовленного сообщения для WebApp.shareMessage
 *   GET  /api/referrals    — { link, invited, unclaimed }: ссылка-приглашение и сколько друзей пришло
 *   POST /api/referrals/claim — { claimed }: за скольких друзей выдать награду (монеты начисляет игра)
 *   POST /api/errors       — { message, stack, version, platform }: ошибка из игры; без подписи
 *   POST /api/events       — событие аналитики: запуск или итог партии (см. events.ts); без подписи
 *   POST /api/bot          — вебхук Telegram: на /start отвечает приветствием (см. bot.ts); по секрету в заголовке
 */
import { connectWebhook, isFromTelegram, SECRET_HEADER, startChatId, welcomeReply } from './bot';
import { isDailyRun, oldestKeptDay, utcDay } from './daily';
import { ERRORS_MAX, errorFingerprint, parseErrorReport } from './errors';
import { parseEvent } from './events';
import { type TelegramUser, verifyInitData } from './initData';
import { displayName, parseScore, plausibleScore } from './players';
import { inviteLink, parseReferrer } from './referrals';
import { preparedMessageId, shareResult } from './share';

export interface Env {
  DB: D1Database;
  BOT_TOKEN: string; // секрет: wrangler secret put BOT_TOKEN, локально — worker/.dev.vars
  ALLOWED_ORIGINS: string; // через запятую: откуда игре можно ходить в API
  APP_URL: string; // ссылка на мини-апп (https://t.me/<бот>/<приложение>) для кнопки «Играть»; пусто — делиться нельзя
  API_URL: string; // адрес самого воркера: сюда Telegram присылает сообщения боту
}

const LEADERBOARD_SIZE = 50;

interface LeaderRow {
  name: string;
  score: number;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (error: string, status: number) => json({ error }, status);

interface Auth {
  user: TelegramUser;
  startParam?: string;
}

/** Игрок из заголовка Authorization; null — заголовка нет или подпись неверна. */
async function authorize(request: Request, env: Env): Promise<Auth | null> {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('tma ')) return null;
  const result = await verifyInitData(header.slice(4), env.BOT_TOKEN);
  return result.ok ? { user: result.user, startParam: result.startParam } : null;
}

async function rankOf(env: Env, score: number): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS above FROM players WHERE best_score > ?')
    .bind(score)
    .first<{ above: number }>();
  return (row?.above ?? 0) + 1;
}

async function leaderboard(request: Request, env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT name, best_score AS score FROM players WHERE best_score > 0 ORDER BY best_score DESC, updated_at ASC LIMIT ?',
  )
    .bind(LEADERBOARD_SIZE)
    .all<LeaderRow>();

  const user = (await authorize(request, env))?.user;
  let me: { rank: number; score: number } | null = null;
  let friends: FriendRow[] | null = null;
  if (user) {
    const row = await env.DB.prepare('SELECT best_score FROM players WHERE id = ?')
      .bind(user.id)
      .first<{ best_score: number }>();
    if (row && row.best_score > 0) me = { rank: await rankOf(env, row.best_score), score: row.best_score };
    friends = await friendsBoard(env, user.id);
  }
  return json({ top: results, me, friends });
}

interface FriendRow extends LeaderRow {
  me: boolean;
}

const FRIENDS_SIZE = 100;

/** Таблица среди друзей: сам игрок, кого он пригласил и кто пригласил его. Сам игрок — даже без очков. */
async function friendsBoard(env: Env, playerId: number): Promise<FriendRow[]> {
  const { results } = await env.DB.prepare(
    `WITH circle (id) AS (
       SELECT ?1
       UNION SELECT invitee_id FROM referrals WHERE referrer_id = ?1
       UNION SELECT referrer_id FROM referrals WHERE invitee_id = ?1
     )
     SELECT p.name, p.best_score AS score, p.id = ?1 AS me
     FROM players p JOIN circle c ON c.id = p.id
     WHERE p.best_score > 0 OR p.id = ?1
     ORDER BY p.best_score DESC, p.updated_at ASC
     LIMIT ?2`,
  )
    .bind(playerId, FRIENDS_SIZE)
    .all<{ name: string; score: number; me: number }>();
  return results.map((r) => ({ name: r.name, score: r.score, me: r.me === 1 }));
}

/** Засчитать друга пригласившему — только если тот сам уже играл. Повторно не засчитывается (invitee_id — ключ). */
async function recordReferral(env: Env, invitee: number, startParam: string | undefined, now: number) {
  const referrer = parseReferrer(startParam, invitee);
  if (referrer === null) return;
  await env.DB.prepare(
    `INSERT INTO referrals (invitee_id, referrer_id, created_at)
     SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM players WHERE id = ?2)
     ON CONFLICT (invitee_id) DO NOTHING`,
  )
    .bind(invitee, referrer, now)
    .run();
}

/**
 * Партия началась: запоминаем время старта по своим часам — клиенту в этом верить нельзя.
 * Испытание дня помечаем днём старта: результат пойдёт в таблицу этого дня.
 */
async function startRun(request: Request, env: Env): Promise<Response> {
  const user = (await authorize(request, env))?.user;
  if (!user) return fail('unauthorized', 401);
  const now = Date.now();
  const daily = isDailyRun(await request.json().catch(() => null)) ? utcDay(now) : null;
  await env.DB.prepare(
    `INSERT INTO runs (player_id, started_at, daily) VALUES (?1, ?2, ?3)
     ON CONFLICT (player_id) DO UPDATE SET started_at = excluded.started_at, daily = excluded.daily`,
  )
    .bind(user.id, now, daily)
    .run();
  return json({ ok: true, daily });
}

async function dailyRankOf(env: Env, day: string, score: number): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS above FROM daily_scores WHERE day = ? AND score > ?')
    .bind(day, score)
    .first<{ above: number }>();
  return (row?.above ?? 0) + 1;
}

/** Таблица испытания сегодняшнего дня (UTC); с подписью — ещё своё место. */
async function dailyBoard(request: Request, env: Env): Promise<Response> {
  const day = utcDay(Date.now());
  const { results } = await env.DB.prepare(
    'SELECT name, score FROM daily_scores WHERE day = ? ORDER BY score DESC, updated_at ASC LIMIT ?',
  )
    .bind(day, LEADERBOARD_SIZE)
    .all<LeaderRow>();

  const user = (await authorize(request, env))?.user;
  let me: { rank: number; score: number } | null = null;
  if (user) {
    const row = await env.DB.prepare('SELECT score FROM daily_scores WHERE day = ? AND player_id = ?')
      .bind(day, user.id)
      .first<{ score: number }>();
    if (row) me = { rank: await dailyRankOf(env, day, row.score), score: row.score };
  }
  return json({ day, top: results, me });
}

/** Результат испытания: лучший за день не уменьшается; заодно удаляем таблицы старше DAILY_KEEP_DAYS. */
async function recordDaily(env: Env, user: TelegramUser, day: string, score: number, now: number) {
  const [, upsert] = await env.DB.batch([
    env.DB.prepare('DELETE FROM daily_scores WHERE day < ?').bind(oldestKeptDay(now)),
    env.DB.prepare(
      `INSERT INTO daily_scores (day, player_id, name, score, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (day, player_id) DO UPDATE SET
         name = excluded.name,
         updated_at = CASE WHEN excluded.score > score THEN excluded.updated_at ELSE updated_at END,
         score = MAX(score, excluded.score)
       RETURNING score`,
    ).bind(day, user.id, displayName(user), score, now),
  ]);
  const best = (upsert.results[0] as { score: number } | undefined)?.score ?? score;
  return { best, rank: await dailyRankOf(env, day, best) };
}

async function submitScore(request: Request, env: Env): Promise<Response> {
  const auth = await authorize(request, env);
  if (!auth) return fail('unauthorized', 401);
  const { user } = auth;
  const score = parseScore(await request.json().catch(() => null));
  if (score === null) return fail('bad-score', 400);

  const now = Date.now();
  // Партия закрывается при любой попытке: нельзя подождать и прислать то же ещё раз
  const run = await env.DB.prepare('DELETE FROM runs WHERE player_id = ? RETURNING started_at, daily')
    .bind(user.id)
    .first<{ started_at: number; daily: string | null }>();
  if (!run) return fail('no-run', 409);
  if (!plausibleScore(score, now - run.started_at)) {
    console.warn('implausible score', user.id, score, now - run.started_at);
    return fail('implausible', 422);
  }

  // Приглашение засчитывается новому игроку: кто уже играл, тот пришёл не по ссылке
  const known = await env.DB.prepare('SELECT 1 FROM players WHERE id = ?').bind(user.id).first();
  if (!known) await recordReferral(env, user.id, auth.startParam, now);

  // Лучший результат не уменьшается; имя обновляем — игрок мог его сменить
  const row = await env.DB.prepare(
    `INSERT INTO players (id, name, best_score, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name,
       updated_at = CASE WHEN excluded.best_score > best_score THEN excluded.updated_at ELSE updated_at END,
       best_score = MAX(best_score, excluded.best_score)
     RETURNING best_score`,
  )
    .bind(user.id, displayName(user), score, now)
    .first<{ best_score: number }>();

  const best = row?.best_score ?? score;
  const daily = run.daily ? await recordDaily(env, user, run.daily, score, now) : null;
  return json({ best, rank: await rankOf(env, best), daily });
}

async function share(request: Request, env: Env): Promise<Response> {
  const user = (await authorize(request, env))?.user;
  if (!user) return fail('unauthorized', 401);
  if (!env.APP_URL) return fail('share-disabled', 503);
  const score = parseScore(await request.json().catch(() => null));
  if (score === null) return fail('bad-score', 400);

  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/savePreparedInlineMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: user.id,
      result: shareResult(user, score, inviteLink(env.APP_URL, user.id)), // «Играть» — сразу приглашение
      allow_user_chats: true,
      allow_group_chats: true,
    }),
  });
  const data: unknown = await res.json().catch(() => null);
  const id = preparedMessageId(data);
  if (!id) {
    console.error('savePreparedInlineMessage', res.status, data);
    return fail('telegram-error', 502);
  }
  return json({ id });
}

/**
 * Ошибка из игры. Повтор известной — +1 к счётчику. Новая записывается всегда:
 * если таблица заполнена, сначала удаляются те, что дольше всех не повторялись.
 */
async function reportError(request: Request, env: Env): Promise<Response> {
  const report = parseErrorReport(await request.json().catch(() => null));
  if (!report) return fail('bad-report', 400);
  const fingerprint = errorFingerprint(report);
  const now = Date.now();
  const seen = await env.DB.prepare('UPDATE errors SET count = count + 1, last_seen = ? WHERE fingerprint = ?')
    .bind(now, fingerprint)
    .run();
  if (seen.meta.changes === 0) {
    // batch в D1 — одна транзакция: удаление и вставка не перемешаются с соседним запросом
    await env.DB.batch([
      env.DB.prepare(
        `DELETE FROM errors WHERE fingerprint IN (
           SELECT fingerprint FROM errors ORDER BY last_seen
           LIMIT max(0, (SELECT COUNT(*) FROM errors) - ?1 + 1))`,
      ).bind(ERRORS_MAX),
      env.DB.prepare(
        `INSERT INTO errors (fingerprint, message, stack, version, platform, first_seen, last_seen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (fingerprint) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen`,
      ).bind(fingerprint, report.message, report.stack, report.version, report.platform, now),
    ]);
  }
  return json({ ok: true });
}

/** Событие аналитики — одна строка в events. */
async function recordEvent(request: Request, env: Env): Promise<Response> {
  const e = parseEvent(await request.json().catch(() => null));
  if (!e) return fail('bad-event', 400);
  const run = e.type === 'run' ? e : null;
  await env.DB.prepare(
    `INSERT INTO events (at, type, device, version, platform, score, wave, seconds, cause, weapon, weapon_level, start_weapon, main_weapon)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      Date.now(),
      e.type,
      e.device,
      e.version,
      e.platform,
      run?.score ?? null,
      run?.wave ?? null,
      run?.seconds ?? null,
      run?.cause ?? null,
      run?.weapon ?? null,
      run?.weaponLevel ?? null,
      run?.startWeapon ?? null,
      run?.mainWeapon ?? null,
    )
    .run();
  return json({ ok: true });
}

async function referrals(request: Request, env: Env): Promise<Response> {
  const user = (await authorize(request, env))?.user;
  if (!user) return fail('unauthorized', 401);
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS invited, COALESCE(SUM(rewarded = 0), 0) AS unclaimed FROM referrals WHERE referrer_id = ?',
  )
    .bind(user.id)
    .first<{ invited: number; unclaimed: number }>();
  return json({
    link: env.APP_URL ? inviteLink(env.APP_URL, user.id) : null,
    invited: row?.invited ?? 0,
    unclaimed: row?.unclaimed ?? 0,
  });
}

async function claimReferrals(request: Request, env: Env): Promise<Response> {
  const user = (await authorize(request, env))?.user;
  if (!user) return fail('unauthorized', 401);
  // Одним запросом: двойное нажатие не выдаст награду дважды
  const { results } = await env.DB.prepare(
    'UPDATE referrals SET rewarded = 1 WHERE referrer_id = ? AND rewarded = 0 RETURNING invitee_id',
  )
    .bind(user.id)
    .all();
  return json({ claimed: results.length });
}

/** Сообщение боту. На всё, кроме /start, — просто 200, иначе Telegram будет присылать его снова. */
async function botUpdate(request: Request, env: Env): Promise<Response> {
  if (!(await isFromTelegram(request.headers.get(SECRET_HEADER), env.BOT_TOKEN))) return fail('unauthorized', 401);
  const chatId = startChatId(await request.json().catch(() => null));
  return json(chatId !== null && env.APP_URL ? welcomeReply(chatId, env.APP_URL) : { ok: true });
}

export default {
  async fetch(request, env): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    const route = `${request.method} ${pathname}`;
    let response: Response;
    try {
      if (route === 'GET /api/health') response = json({ ok: true });
      else if (route === 'GET /api/leaderboard') response = await leaderboard(request, env);
      else if (route === 'GET /api/daily') response = await dailyBoard(request, env);
      else if (route === 'POST /api/run') response = await startRun(request, env);
      else if (route === 'POST /api/errors') response = await reportError(request, env);
      else if (route === 'POST /api/events') response = await recordEvent(request, env);
      else if (route === 'POST /api/score') response = await submitScore(request, env);
      else if (route === 'POST /api/share') response = await share(request, env);
      else if (route === 'GET /api/referrals') response = await referrals(request, env);
      else if (route === 'POST /api/referrals/claim') response = await claimReferrals(request, env);
      else if (route === 'POST /api/bot') response = await botUpdate(request, env);
      else response = fail('not-found', 404);
    } catch (err) {
      console.error(err);
      response = fail('server-error', 500);
    }
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
    return response;
  },

  /** Раз в час (crons в wrangler.toml): бот подключён к этому воркеру. */
  async scheduled(_event, env): Promise<void> {
    const result = await connectWebhook(env.BOT_TOKEN, env.API_URL);
    if (result === 'foreign') console.error('webhook: у бота стоит чужой вебхук, не трогаем');
    else console.log('webhook:', result);
  },
} satisfies ExportedHandler<Env>;
