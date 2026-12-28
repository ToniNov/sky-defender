/**
 * Ответ бота в чате: на /start — приветствие с кнопкой «Играть».
 * Telegram присылает сообщения на POST /api/bot (вебхук, подключается `npm run bot:webhook`).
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

/** Секрет вебхука выводится из токена бота. Та же формула — в scripts/set-webhook.mjs. */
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
