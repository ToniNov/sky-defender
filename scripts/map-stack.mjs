// Расшифровка минифицированного стека ошибки по картам исходников.
//
//   npm run errors:map -- <папка с картами>  < stack.txt
//   pbpaste | npm run errors:map -- sourcemaps
//
// Папка с картами — артефакт `sourcemaps-<commit>` со страницы запуска деплоя в GitHub Actions
// (или dist/ после локального `npm run build` той же версии). Имя чанка с хешем (index-AbC123.js)
// само показывает, какая сборка нужна: карты от другой сборки дадут неверные строки.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, basename } from 'node:path'
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping'

const dir = process.argv[2]
if (!dir) {
  console.error('Укажите папку с картами: npm run errors:map -- <папка>  < stack.txt')
  process.exit(1)
}

/** Все *.js.map в папке (рекурсивно): имя чанка → путь к карте. */
function findMaps(root) {
  const maps = new Map()
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (name.endsWith('.js.map')) maps.set(basename(name, '.map'), path)
    }
  }
  walk(root)
  return maps
}

const maps = findMaps(dir)
if (maps.size === 0) {
  console.error(`В ${dir} нет файлов .js.map`)
  process.exit(1)
}

const traces = new Map() // разобранные карты, чтобы не читать файл на каждую строку
const traceFor = (chunk) => {
  if (!traces.has(chunk)) {
    const path = maps.get(chunk)
    traces.set(chunk, path ? new TraceMap(readFileSync(path, 'utf8')) : null)
  }
  return traces.get(chunk)
}

const missing = new Set()
const stack = readFileSync(0, 'utf8')

// Место в стеке: «…/assets/index-AbC123.js:1:23456» (Chrome: «at f (url:l:c)», Safari/Firefox: «f@url:l:c»)
const mapped = stack.replace(/(?:[^\s()@]*\/)?([\w.-]+\.js):(\d+):(\d+)/g, (whole, chunk, line, column) => {
  const trace = traceFor(chunk)
  if (!trace) {
    missing.add(chunk)
    return whole
  }
  const pos = originalPositionFor(trace, { line: Number(line), column: Number(column) - 1 }) // в стеке колонки с 1, в картах с 0
  if (!pos.source) return whole
  const source = pos.source.replace(/^(\.\.\/)+/, '')
  return `${source}:${pos.line}:${pos.column + 1}${pos.name ? ` [${pos.name}]` : ''}`
})

process.stdout.write(mapped.endsWith('\n') ? mapped : `${mapped}\n`)
if (missing.size > 0) console.error(`Нет карт для: ${[...missing].join(', ')} — нужен артефакт той же сборки`)
