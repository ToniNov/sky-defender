// Обложка мини-аппа для BotFather (640×360) из нарисованных кораблей игры.
//
//   node scripts/make-cover.mjs
//
// Сцену собирает HTML-страница, снимок делает Playwright (Chromium из devDependencies).
// Результат: docs/botfather/cover.jpg (без текста) и cover-title.jpg (с названием шрифтом игры).
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const SHIPS = 'src/assets/ships';
const OUT = 'docs/botfather';
const W = 640;
const H = 360;

const img = (name) => `data:image/png;base64,${readFileSync(`${SHIPS}/${name}.png`).toString('base64')}`;

// Цвета игры (src/index.css, пуля — textures.ts)
const BG = '#0b1026';
const GOLD = '#ffd23f';

// Звёзды: детерминированный разброс, чтобы обложка не менялась от запуска к запуску
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const stars = Array.from({ length: 70 }, () => {
  const r = rand() < 0.15 ? 1.6 : 1;
  return `<i style="left:${(rand() * W).toFixed(0)}px;top:${(rand() * H).toFixed(0)}px;width:${r * 2}px;height:${r * 2}px;opacity:${(0.25 + rand() * 0.6).toFixed(2)}"></i>`;
}).join('');

/** Корабль: центр (x, y), размер квадрата, поворот. */
const ship = (name, x, y, size, extra = '') =>
  `<img src="${img(name)}" style="left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;${extra}">`;

/** Пуля игрока как в игре: золотая капсула 6×18 с белой серединой, крупнее в 1.4 раза. */
const bullet = (x, y) => `<b style="left:${x}px;top:${y}px"></b>`;

const PLAYER = { x: 175, y: 262, size: 150 };
const GUNS = [PLAYER.x - 17, PLAYER.x + 11]; // два ствола
const bullets = GUNS.flatMap((x) => [150, 108, 66].map((y) => bullet(x, y))).join('');

function page(title) {
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Russo+One&display=block&subset=cyrillic" rel="stylesheet">
<style>
  html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
  body {
    position: relative;
    background:
      radial-gradient(ellipse 120% 70% at 40% 0%, #1c2c66 0%, transparent 60%),
      radial-gradient(ellipse 70% 60% at 90% 100%, #2a1550 0%, transparent 65%),
      ${BG};
  }
  i { position: absolute; border-radius: 50%; background: #fff; }
  img { position: absolute; image-rendering: auto; }
  b {
    position: absolute; width: 8px; height: 25px; border-radius: 4px; background: ${GOLD};
    box-shadow: 0 0 10px 2px rgba(255, 210, 63, 0.55);
  }
  b::after { content: ''; position: absolute; left: 2px; top: 3px; width: 4px; height: 18px; border-radius: 2px; background: #fff; }
  .glow { position: absolute; border-radius: 50%; filter: blur(2px); }
  .burst {
    left: ${GUNS[0] - 52}px; top: -6px; width: 130px; height: 130px;
    background: radial-gradient(circle, #fff 0%, #fff6c8 14%, ${GOLD} 30%, rgba(255, 159, 28, 0.6) 48%, rgba(255, 77, 141, 0.15) 66%, transparent 72%);
  }
  .engine {
    left: ${PLAYER.x - 40}px; top: ${PLAYER.y + 28}px; width: 80px; height: 80px;
    background: radial-gradient(circle, rgba(111, 200, 255, 0.55), transparent 65%);
  }
  .spark { position: absolute; width: 5px; height: 5px; border-radius: 50%; background: ${GOLD}; box-shadow: 0 0 6px ${GOLD}; }
  h1 {
    position: absolute; right: 28px; bottom: 26px; margin: 0; text-align: right;
    font: 400 40px/1.02 'Russo One', sans-serif; letter-spacing: 0.5px;
    background: linear-gradient(180deg, #fff 0%, #cfe0ff 100%); -webkit-background-clip: text; color: transparent;
    filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.35)) drop-shadow(0 0 18px rgba(63, 169, 245, 0.45));
  }
</style></head><body>
${stars}
<div class="glow engine"></div>
${ship('player-classic', PLAYER.x, PLAYER.y, PLAYER.size, 'filter: drop-shadow(0 8px 18px rgba(63,169,245,0.5))')}
${bullets}
${ship('enemy-scout', GUNS[0] + 4, 30, 70, 'opacity:0.9')}
<div class="glow burst"></div>
${[[-46, 8], [40, -4], [-30, 58], [52, 44], [6, 74]].map(([dx, dy]) => `<span class="spark" style="left:${GUNS[0] + 4 + dx}px;top:${44 + dy}px"></span>`).join('')}
${ship('enemy-saucer', 345, 92, 96)}
${ship('enemy-shielder', 470, 48, 88)}
${ship('enemy-scout', 575, 122, 66)}
${ship('enemy-scout', 420, 178, 60)}
${title ? '<h1>Небесный<br>патруль</h1>' : ''}
</body></html>`;
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
for (const [file, title] of [['cover.jpg', false], ['cover-title.jpg', true]]) {
  await tab.setContent(page(title), { waitUntil: 'networkidle' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: `${OUT}/${file}`, type: 'jpeg', quality: 92 });
  console.log(`${OUT}/${file}`);
}
await browser.close();
