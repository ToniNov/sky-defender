/**
 * Ответ бота в чате: на /start — приветствие с кнопкой «Играть».
 * Telegram присылает сообщения на POST /api/bot (вебхук); подключает его сам воркер по расписанию — connectWebhook.
 * https://core.telegram.org/bots/api#setwebhook
 */
import { hmac, safeEqual, toHex } from './initData';

/** Заголовок, в котором Telegram возвращает secret_token из setWebhook. */
export const SECRET_HEADER = 'X-Telegram-Bot-Api-Secret-Token';

export const WELCOME_TEXT = [
  '🛩 Добро пожаловать в «Небесный патруль»!',
  '',
  'Веди самолёт пальцем — он стреляет сам. Сбивай пришельцев, собирай бонусы и обгоняй друзей в таблице рекордов.',
  '',
  'Жми «Играть» — партия идёт пару минут.',
].join('\n');

/** Секрет вебхука выводится из токена бота — отдельный секрет заводить не нужно. */
export async function webhookSecret(botToken: string): Promise<string> {
  return toHex(await hmac(new TextEncoder().encode('TelegramWebhook'), botToken));
}

/** Запрос действительно от Telegram: секрет в заголовке совпал. */
export async function isFromTelegram(header: string | null, botToken: string): Promise<boolean> {
  return header !== null && safeEqual(header, await webhookSecret(botToken));
}

/** Чат, из которого пришёл /start; null — другое сообщение или не личный чат. */
export function startChatId(update: unknown): number | null {
  if (typeof update !== 'object' || update === null) return null;
  const { message } = update as { message?: { text?: unknown; chat?: { id?: unknown; type?: unknown } } | null };
  const { text, chat } = message ?? {};
  if (typeof text !== 'string' || !/^\/start(@\w+)?(\s|$)/.test(text)) return null;
  return chat?.type === 'private' && typeof chat.id === 'number' ? chat.id : null;
}

/** Приветствие. Вызов Bot API можно вернуть прямо в ответе на вебхук — отдельный запрос не нужен. */
export function welcomeReply(chatId: number, appUrl: string) {
  const url = new URL(appUrl);
  url.searchParams.set('startapp', 'start'); // с startapp ссылка открывает игру, а не чат с ботом
  return {
    method: 'sendMessage',
    chat_id: chatId,
    text: WELCOME_TEXT,
    reply_markup: { inline_keyboard: [[{ text: '✈️ Играть', url: url.toString() }]] },
  };
}

/** Вызов Bot API. В текст ошибки попадает только ответ Telegram, но не адрес с токеном. */
async function callBot(botToken: string, method: string, body: object = {}): Promise<unknown> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown; description?: string } | null;
  if (!data?.ok) throw new Error(`${method}: ${data?.description ?? res.status}`);
  return data.result;
}

/**
 * Подключить бота к <apiUrl>/api/bot. Зовётся по расписанию и каждый раз обновляет секрет:
 * после смены токена адрес прежний, а секрет другой. Чужой вебхук не трогает — вернёт 'foreign'.
 */
export async function connectWebhook(botToken: string, apiUrl: string): Promise<'connected' | 'refreshed' | 'foreign'> {
  const url = `${apiUrl}/api/bot`;
  const info = (await callBot(botToken, 'getWebhookInfo')) as { url?: string };
  if (info.url && info.url !== url) return 'foreign';
  await callBot(botToken, 'setWebhook', {
    url,
    secret_token: await webhookSecret(botToken),
    allowed_updates: ['message'],
    drop_pending_updates: !info.url, // при первом подключении не отвечать на старые /start
  });
  return info.url ? 'refreshed' : 'connected';
}
