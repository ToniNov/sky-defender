import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectWebhook, isFromTelegram, SECRET_HEADER, startChatId, WELCOME_TEXT, webhookSecret, welcomeReply } from './bot';
import worker, { type Env } from './index';

const TOKEN = '123456:TEST-token';
const start = (text: string, type = 'private') => ({ update_id: 1, message: { text, chat: { id: 42, type } } });

describe('webhookSecret', () => {
  it('постоянный для токена и подходит под ограничения Telegram', async () => {
    const secret = await webhookSecret(TOKEN);
    // createHmac('sha256', 'TelegramWebhook').update(TOKEN).digest('hex')
    expect(secret).toBe('bf32bc9fa6c74aa60230d0317968df0e90be505953f0ab460cae9ac5378b7e0d');
    expect(secret).toMatch(/^[\w-]{1,256}$/);
  });

  it('чужой или пустой секрет не проходит', async () => {
    expect(await isFromTelegram(await webhookSecret(TOKEN), TOKEN)).toBe(true);
    expect(await isFromTelegram(await webhookSecret('other'), TOKEN)).toBe(false);
    expect(await isFromTelegram('', TOKEN)).toBe(false);
    expect(await isFromTelegram(null, TOKEN)).toBe(false);
  });
});

describe('startChatId', () => {
  it('/start в личном чате, в том числе с параметром', () => {
    expect(startChatId(start('/start'))).toBe(42);
    expect(startChatId(start('/start ref_7'))).toBe(42);
    expect(startChatId(start('/start@sky_patrol_game_bot'))).toBe(42);
  });

  it('остальное — null', () => {
    expect(startChatId(start('/started'))).toBeNull();
    expect(startChatId(start('привет'))).toBeNull();
    expect(startChatId(start('/start', 'group'))).toBeNull();
    expect(startChatId({ message: null })).toBeNull();
    expect(startChatId({ message: { photo: [] } })).toBeNull();
    expect(startChatId(null)).toBeNull();
  });
});

describe('POST /api/bot', () => {
  const env = { BOT_TOKEN: TOKEN, ALLOWED_ORIGINS: '', APP_URL: 'https://t.me/bot' } as Env;
  const handler = worker.fetch as unknown as (request: Request, env: Env) => Promise<Response>;
  const send = (body: string, secret: string) =>
    handler(new Request('https://api.test/api/bot', { method: 'POST', body, headers: { [SECRET_HEADER]: secret } }), env);

  afterEach(() => vi.restoreAllMocks());

  it('на /start отвечает приветствием с кнопкой на игру', async () => {
    const res = await send(JSON.stringify(start('/start')), await webhookSecret(TOKEN));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(welcomeReply(42, 'https://t.me/bot'));
    expect(welcomeReply(42, 'https://t.me/bot')).toMatchObject({
      method: 'sendMessage',
      chat_id: 42,
      text: WELCOME_TEXT,
      reply_markup: { inline_keyboard: [[{ url: 'https://t.me/bot?startapp=start' }]] },
    });
  });

  it('другое сообщение и мусор — 200 без ответа, чтобы Telegram не повторял', async () => {
    const secret = await webhookSecret(TOKEN);
    for (const body of [JSON.stringify(start('привет')), 'не json']) {
      const res = await send(body, secret);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
  });

  it('без верного секрета — 401', async () => {
    expect((await send(JSON.stringify(start('/start')), 'bad')).status).toBe(401);
  });
});

describe('connectWebhook', () => {
  const API = 'https://api.test';
  afterEach(() => vi.unstubAllGlobals());

  /** Подменяет Bot API: какой вебхук стоит сейчас; возвращает список вызовов. */
  function stubBotApi(currentUrl: string) {
    const calls: { method: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      const method = url.split('/').pop() ?? '';
      calls.push({ method, body: JSON.parse(init.body) });
      return Response.json({ ok: true, result: method === 'getWebhookInfo' ? { url: currentUrl } : true });
    });
    return calls;
  }

  it('первое подключение: наш адрес, секрет, старые сообщения отброшены', async () => {
    const calls = stubBotApi('');
    expect(await connectWebhook(TOKEN, API)).toBe('connected');
    expect(calls[1]).toEqual({
      method: 'setWebhook',
      body: {
        url: 'https://api.test/api/bot',
        secret_token: await webhookSecret(TOKEN),
        allowed_updates: ['message'],
        drop_pending_updates: true,
      },
    });
  });

  it('уже подключён — обновляет секрет, но ждущие сообщения не теряет', async () => {
    const calls = stubBotApi('https://api.test/api/bot');
    expect(await connectWebhook(TOKEN, API)).toBe('refreshed');
    expect(calls[1]).toMatchObject({ method: 'setWebhook', body: { drop_pending_updates: false } });
  });

  it('чужой вебхук не трогает', async () => {
    const calls = stubBotApi('https://other.test/hook');
    expect(await connectWebhook(TOKEN, API)).toBe('foreign');
    expect(calls.map((c) => c.method)).toEqual(['getWebhookInfo']);
  });

  it('отказ Telegram — ошибка без токена в тексте', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ ok: false, description: 'Unauthorized' }, { status: 401 }));
    await expect(connectWebhook(TOKEN, API)).rejects.toThrow(/^getWebhookInfo: Unauthorized$/);
  });
});
