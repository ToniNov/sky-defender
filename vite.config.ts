import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig } from 'vitest/config'

// Для превью вне Telegram: убираем внешний скрипт telegram-web-app.js
const stripTelegramScript = (): Plugin => ({
  name: 'strip-telegram-script',
  transformIndexHtml: (html) => html.replace(/\s*<!--[^>]*Telegram[^>]*-->\s*<script[^>]*telegram-web-app\.js[^>]*><\/script>/, ''),
})

export default defineConfig(({ mode }) => {
  const single = mode === 'single' // npm run build:single → один HTML-файл со всем внутри
  return {
    base: './', // работает с любого пути, в т.ч. GitHub Pages
    plugins: [react(), ...(single ? [viteSingleFile(), stripTelegramScript()] : [])],
    build: {
      chunkSizeWarningLimit: 1500,
      // 'hidden': карты .map пишутся, но ссылки на них в .js нет; на Pages их не выкладываем (deploy.yml),
      // а храним артефактом сборки — для расшифровки стеков из npm run api:errors (scripts/map-stack.mjs)
      sourcemap: single ? false : 'hidden',
      ...(single ? { outDir: 'dist-single' } : {}),
    },
    server: { host: true }, // доступ с телефона в локальной сети
    test: { include: ['src/**/*.test.ts', 'worker/src/**/*.test.ts'] }, // Vitest: только тесты логики; e2e/ — Playwright
  }
})
