// Подключить бота к API: Telegram будет присылать сообщения на <адрес API>/api/bot.
// Запускать один раз после `npm run api:deploy` (и ещё раз, если сменился токен бота или адрес API).
//
//   npm run bot:webhook                      # токен из worker/.dev.vars
//   BOT_TOKEN=... npm run bot:webhook        # токен из переменной окружения
//   npm run bot:webhook -- https://api.example.workers.dev   # другой адрес API
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

const BOT = 'sky_patrol_game_bot'
const api = (process.argv[2] ?? 'https://sky-defender-api.sky-defender.workers.dev').replace(/\/+$/, '')
const url = `${api}/api/bot`

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

function readToken() {
  if (process.env.BOT_TOKEN) return process.env.BOT_TOKEN.trim()
  const file = new URL('../worker/.dev.vars', import.meta.url)
  if (!existsSync(file)) return ''
  const line = readFileSync(file, 'utf8').match(/^\s*BOT_TOKEN\s*=\s*(.+)$/m)
  return line ? line[1].trim().replace(/^(['"])(.*)\1$/, '$2') : ''
}

const token = readToken()
if (!token) fail('Нет токена: задайте BOT_TOKEN или worker/.dev.vars')

/** Вызов Bot API. Адрес с токеном в сообщения об ошибках не попадает. */
async function call(method, body = {}) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => fail(`${method}: нет связи с Telegram`))
  const data = await res.json().catch(() => null)
  if (!data?.ok) fail(`${method}: ${data?.description ?? res.status}`)
  return data.result
}

const me = await call('getMe')
if (me.username !== BOT) fail(`Токен от другого бота: @${me.username}, нужен @${BOT}`)

const current = await call('getWebhookInfo')
if (current.url && current.url !== url) fail(`У бота уже есть другой вебхук: ${current.url} — сначала отключите его`)

await call('setWebhook', {
  url,
  secret_token: createHmac('sha256', 'TelegramWebhook').update(token).digest('hex'), // как webhookSecret в worker/src/bot.ts
  allowed_updates: ['message'],
  drop_pending_updates: true, // не отвечать на старые /start
})
console.log(`Готово: @${BOT} → ${url}. Проверьте: отправьте боту /start`)
