import { Container, Sprite } from 'pixi.js';
import { sfx } from '../audio';
import {
  COINS,
  DEFAULT_SKIN,
  DEFAULT_WEAPON,
  ENEMY,
  NEW_YEAR,
  NO_UPGRADES,
  PLAYER,
  POWER_UP,
  WEAPONS,
  type EnemyKind,
  type PowerUpKind,
  type SkinName,
  type Upgrades,
  type Weapon,
  type WeaponKind,
} from './balance';
import type { WorldDebug } from './debug';
import { seededRng, type Rng } from './random';
import { isNewYear } from './season';
import type { Textures } from './textures';
import { WEAPON_LOOK } from './weaponLook';
import { FORMATIONS, type FormationName } from './waves';
import { collide, type Battle, type HitCause, type Killer } from './world/collisions';
import { Effects } from './world/Effects';
import { bossAttack, Enemies, type Enemy } from './world/Enemies';
import { Field } from './world/Field';
import { Pickups, randomCapsule } from './world/Pickups';
import { Player } from './world/Player';
import { Projectiles } from './world/Projectiles';
import { Snow } from './world/Snow';
import {
  addLife,
  bossDrop,
  comboMultiplier,
  killScore,
  mainWeapon,
  pickWeapon,
  rollDrop,
  startStats,
  takeHit,
} from './world/rules';
import { Waves } from './world/Waves';

/**
 * Игровой мир. Обычный TypeScript-класс без React:
 * объектов на экране сотни и они меняются каждый кадр, поэтому
 * гонять их через state React было бы медленно. React только
 * запускает мир, передаёт ему ввод и показывает HUD по событиям.
 *
 * World — дирижёр: создаёт модули из ./world/, задаёт порядок кадра и решает то,
 * что задевает сразу несколько модулей (сбит враг, попали в игрока, подобран бонус, бомба).
 * Числа правил — в world/rules.ts, баланс — в balance.ts.
 */

export type { EnemyKind } from './balance';
export type UpdateMode = 'run' | 'idle' | 'frozen';

/** С чем игрок вылетает: улучшения, скин и стартовое оружие из ангара. */
export interface Loadout {
  upgrades: Upgrades;
  skin: SkinName;
  weapon: WeaponKind;
  /** Испытание дня: зерно случайностей — у всех с одним зерном одни и те же волны и выпадения. Нет — обычная партия. */
  seed?: number;
}

export interface WorldEvents {
  score(n: number): void;
  lives(n: number): void;
  weapon(w: Weapon): void;
  /** Множитель очков за врагов (1 — комбо нет). */
  combo(multiplier: number): void;
  hit(): void;
  /** Игрок сбил врага kind оружием или бомбой (by). */
  kill(kind: EnemyKind, by: Killer): void;
  powerUp(): void;
  /** Монет собрано за партию. */
  coins(n: number): void;
  /** Началась волна n. */
  wave(n: number): void;
  /** Сбит флагман; flawless — игрок не потерял ни одной жизни, пока тот был на поле. */
  bossDown(flawless: boolean): void;
  gameOver(score: number, death: Death): void;
  /** Сцена построена и подключена — можно начинать партию. Зовёт Game.tsx (сцена грузится лениво), не сам мир. */
  ready(): void;
}

export type { HitCause, Killer };

/** Как кончилась партия — для аналитики. */
export interface Death {
  /** Последнее попадание. */
  cause: HitCause;
  /** Сколько секунд шла партия (без пауз). */
  seconds: number;
  /** Оружие в момент гибели (уровень уже после последнего попадания). */
  weapon: Weapon;
  /** С каким видом вылетел из ангара. */
  startWeapon: WeaponKind;
  /** С каким видом провёл больше всего времени. */
  mainWeapon: WeaponKind;
}

interface Star {
  s: Sprite;
  speed: number;
}

// Оформление событий, которые решает World (у модулей — свои константы)
const ENEMY_COLOR: Record<EnemyKind, number> = {
  scout: 0x7cf27c,
  saucer: 0x7fd8ff,
  mother: 0xc77dff,
  kamikaze: 0xff5a3c,
  shielder: 0xf2c14e,
  splitter: 0xff8fd8,
  mini: 0xff8fd8,
};
/** Искры при подборе; у капсулы оружия — цвет её вида (WEAPON_LOOK). */
const POWER_UP_COLOR: Record<Exclude<PowerUpKind, 'weapon'>, number> = {
  life: 0xff4d8d,
  shield: 0x5fd4ff,
  magnet: 0xff6b6b,
  bomb: 0xff9f1c,
  gift: 0xe8344e,
};
/** Подпись при подборе: для оружия (если сменился вид — его название) и жизни хватает HUD, остальные стоит назвать. */
const POWER_UP_LABEL: Partial<Record<PowerUpKind, string>> = {
  shield: 'ЩИТ',
  magnet: 'МАГНИТ',
  bomb: 'БОМБА',
  gift: 'ПОДАРОК',
};
const POPUP_BONUS_COLOR = 0xffffff;
/** Второй поток случайностей испытания дня (выпадения) — от того же зерна, но со своей «солью». */
const DROP_SEED_SALT = 0x9e3779b9;
/** Искры от попадания по врагу — цвета оружия: сколько и как быстро разлетаются. Ракета ещё и хлопает. */
const HIT_SPARKS: Record<WeaponKind, { count: number; speed: number }> = {
  gun: { count: 4, speed: 120 },
  spread: { count: 2, speed: 90 },
  laser: { count: 2, speed: 70 }, // луч бьёт тиками часто — искр на тик мало
  pierce: { count: 5, speed: 200 },
  rocket: { count: 14, speed: 220 },
};
const DEFLECT_COLOR = 0xdfe6f2; // искры от щита щитоносца
const COIN_COLOR = 0xffd23f;
const DAMAGE_COLOR = 0xffb020; // игрок потерял жизнь
const DEATH_COLOR = 0xff6b3d;
const BOMB_SHAKE = 18;
const DEATH_DELAY = 1.3; // сек от гибели до экрана «Самолёт сбит»

export class World {
  readonly root = new Container();
  readonly keys = new Set<string>();

  private ev: WorldEvents;
  private field = new Field();

  // Слои отрисовки (снизу вверх)
  private starLayer = new Container();
  private bulletLayer = new Container();
  private enemyLayer = new Container();
  private itemLayer = new Container();
  private playerLayer = new Container();
  private fxLayer = new Container();

  private player: Player;
  private fx: Effects;
  private shots: Projectiles;
  private enemies: Enemies;
  private pickups: Pickups;
  private waves: Waves;
  private battle: Battle;

  private stars: Star[] = [];
  private snow: Snow;
  /** Новогодние праздники: снег и подарки. По дате при создании мира, e2e меняют через setFestive. */
  private festive = isNewYear(new Date());
  /** Случайности выпадения монет и бонусов; в испытании дня — с зерном. */
  private dropRng: Rng = Math.random;
  private seed: number | null = null;
  private starsPlaced = false;

  private score = 0;
  private coinCount = 0; // монет собрано за партию
  private combo = 0; // врагов сбито подряд без урона
  private upgrades: Upgrades = NO_UPGRADES; // из ангара, на всю партию
  private skin: SkinName = DEFAULT_SKIN;
  private deathTimer = 0;
  private death: Death = {
    cause: 'bullet',
    seconds: 0,
    weapon: { kind: DEFAULT_WEAPON, level: 1 },
    startWeapon: DEFAULT_WEAPON,
    mainWeapon: DEFAULT_WEAPON,
  };
  private startWeapon: WeaponKind = DEFAULT_WEAPON;
  /** Сколько секунд партии в руках был каждый вид — для аналитики. */
  private weaponSeconds: Partial<Record<WeaponKind, number>> = {};
  private autoSpawn = true; // e2e-тесты выключают случайных врагов
  private cheats = { noDamage: false, holdFire: false }; // тоже только для тестов

  constructor(textures: Textures, events: WorldEvents) {
    this.ev = events;
    const field = this.field;
    this.root.addChild(this.starLayer, this.bulletLayer, this.enemyLayer, this.itemLayer, this.playerLayer, this.fxLayer);

    this.player = new Player(textures, field);
    this.playerLayer.addChild(this.player.view);
    this.fx = new Effects(textures, this.fxLayer, this.root, field);
    this.shots = new Projectiles(textures, this.bulletLayer, this.fxLayer, field, this.player, this.fx);
    this.enemies = new Enemies(textures, this.enemyLayer, this.fxLayer, field, this.player, this.shots);
    this.pickups = new Pickups(textures, this.itemLayer, field, this.player);
    this.snow = new Snow(textures.snowflake, this.starLayer);
    this.snow.setOn(this.festive);
    this.waves = new Waves(field, this.enemies, this.fx, (n) => this.ev.wave(n));
    // надписи и вспышка — поверх всех слоёв
    this.root.addChild(this.waves.warnText, this.waves.waveText, this.fx.overlay);

    this.battle = {
      field,
      player: this.player,
      shots: this.shots,
      enemies: this.enemies,
      pickups: this.pickups,
      damageEnemy: (e, x, y, damage, kind) => this.damageEnemy(e, x, y, damage, kind),
      deflect: (x, y) => this.deflect(x, y),
      destroyEnemy: (e, by) => this.destroyEnemy(e, by),
      damagePlayer: (cause) => this.damagePlayer(cause),
      pickCoin: (i) => this.pickCoin(i),
      coinsPicked: () => {
        this.ev.coins(this.coinCount);
        sfx.coin();
      },
      pickPowerUp: (i) => this.pickPowerUp(i),
    };

    for (let i = 0; i < 90; i++) {
      const depth = Math.random();
      const s = new Sprite(textures.star);
      s.anchor.set(0.5);
      s.alpha = 0.15 + depth * 0.85;
      s.scale.set(0.35 + depth * 0.9);
      this.starLayer.addChild(s);
      this.stars.push({ s, speed: 12 + depth * 120 });
    }
  }

  // ───────────── управление снаружи ─────────────

  resize(w: number, h: number) {
    this.field.w = w;
    this.field.h = h;
    if (!this.starsPlaced) {
      for (const st of this.stars) st.s.position.set(Math.random() * w, Math.random() * h);
      this.starsPlaced = true;
    }
    this.snow.resize(w, h);
    if (this.field.alive) this.player.clampToField();
  }

  /** Убрать всё с поля (для главного меню). */
  clear() {
    this.enemies.clear();
    this.shots.clear();
    this.pickups.clear();
    this.fx.clear();
    this.waves.clear();
    this.player.hide();
    this.field.alive = false;
    this.deathTimer = 0;
  }

  /** Новая игра с улучшениями, скином и оружием из ангара. */
  reset({ upgrades, skin, weapon, seed }: Loadout = { upgrades: NO_UPGRADES, skin: DEFAULT_SKIN, weapon: DEFAULT_WEAPON }) {
    this.clear();
    // Испытание дня: волны с появлением врагов и выпадения — два независимых потока от одного зерна,
    // чтобы удача с бонусами не сдвигала состав волн
    this.seed = seed ?? null;
    const waveRng = seed === undefined ? Math.random : seededRng(seed);
    this.waves.rng = waveRng;
    this.enemies.rng = waveRng;
    this.dropRng = seed === undefined ? Math.random : seededRng(seed ^ DROP_SEED_SALT);
    this.upgrades = upgrades;
    this.skin = skin;
    this.startWeapon = weapon;
    this.weaponSeconds = {};
    this.player.reset(startStats(upgrades, weapon), skin);
    this.score = 0;
    this.coinCount = 0;
    this.combo = 0;
    this.field.elapsed = 0;
    this.field.alive = true;
    this.autoSpawn = true;
    this.cheats = { noDamage: false, holdFire: false };
    this.ev.score(0);
    this.ev.lives(this.player.lives);
    this.ev.weapon(this.player.weapon);
    this.ev.combo(1);
    this.ev.coins(0);
    this.waves.start(1);
  }

  /** Перемещение пальцем: самолёт двигается чуть дальше пальца (PLAYER.dragFactor). */
  dragBy(dx: number, dy: number) {
    if (!this.field.alive) return;
    this.player.moveBy(dx * PLAYER.dragFactor, dy * PLAYER.dragFactor);
  }

  update(dtMs: number, mode: UpdateMode) {
    if (mode === 'frozen') return;
    const dt = Math.min(dtMs, 50) / 1000;

    this.updateStars(dt, mode === 'run' ? 1 : 0.6);
    this.snow.update(dt, mode === 'run' ? 1 : 0.6);
    if (mode === 'idle') return;

    this.field.elapsed += dt;

    if (this.field.alive) {
      const { kind } = this.player.weapon;
      this.weaponSeconds[kind] = (this.weaponSeconds[kind] ?? 0) + dt;
      if (this.player.update(dt, this.keys, this.cheats.holdFire)) this.shots.firePlayer();
      if (this.autoSpawn) this.waves.update(dt);
    } else if (this.deathTimer > 0) {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) this.ev.gameOver(this.score, this.death);
    }
    this.shots.updateBeam(this.field.alive && !this.cheats.holdFire);

    this.shots.updateBullets(dt, this.enemies.list.map((e) => e.s));
    this.enemies.update(dt);
    this.shots.updateEnemyFire(dt);
    this.pickups.update(dt);
    this.fx.update(dt);
    this.waves.updateBanners(dt);
    collide(this.battle);
    this.fx.applyShake(dt);
  }

  private updateStars(dt: number, speed: number) {
    const { w, h } = this.field;
    for (const st of this.stars) {
      st.s.y += st.speed * speed * dt;
      if (st.s.y > h + 4) {
        st.s.y = -4;
        st.s.x = Math.random() * w;
      }
    }
  }

  // ───────────── игрок ─────────────

  private damagePlayer(cause: HitCause) {
    if (this.cheats.noDamage) return;
    const p = this.player;
    const { x, y } = p;
    const hit = takeHit({ lives: p.lives, weapon: p.weapon, shield: p.shield, combo: this.combo });

    if (hit.absorbed) {
      // щит принял удар: жизнь, оружие и комбо остаются
      p.setShield(false);
      p.invuln = POWER_UP.shieldBreakInvuln;
      this.fx.setShake(6);
      sfx.shieldBreak();
      this.fx.explode(x, y, POWER_UP_COLOR.shield, 20, 260);
      return;
    }

    p.lives = hit.lives;
    this.ev.lives(p.lives);
    for (const e of this.enemies.list) e.flawless = false;
    if (this.combo !== hit.combo) {
      this.combo = hit.combo;
      this.ev.combo(comboMultiplier(this.combo));
    }
    this.ev.hit();
    this.fx.setShake(12);
    sfx.damage();
    this.fx.explode(x, y, DAMAGE_COLOR, 18, 240);
    if (p.weapon.level !== hit.weapon.level) {
      p.weapon = hit.weapon;
      this.ev.weapon(p.weapon);
    }

    if (p.lives > 0) {
      p.invuln = PLAYER.hitInvuln;
      return;
    }
    this.field.alive = false;
    this.death = {
      cause,
      seconds: this.field.elapsed,
      weapon: p.weapon,
      startWeapon: this.startWeapon,
      mainWeapon: mainWeapon(this.weaponSeconds, this.startWeapon),
    };
    p.view.visible = false;
    this.fx.explode(x, y, DEATH_COLOR, 50, 400);
    this.fx.explode(x, y, 0xffffff, 20, 200);
    this.fx.setShake(22);
    this.deathTimer = DEATH_DELAY;
    sfx.explosion(true);
  }

  // ───────────── враги ─────────────

  private deflect(x: number, y: number) {
    this.fx.explode(x, y, DEFLECT_COLOR, 3, 140);
    sfx.deflect();
  }

  private damageEnemy(e: Enemy, x: number, y: number, damage: number, kind: WeaponKind) {
    e.hp -= damage;
    e.flash = 0.07;
    const { count, speed } = HIT_SPARKS[kind];
    this.fx.explode(x, y, WEAPON_LOOK[kind].color, count, speed);
    if (kind === 'rocket') sfx.rocketHit();
    this.enemies.drawBar(e);
    if (e.hp > 0) sfx.hit();
    else this.destroyEnemy(e, kind);
  }

  /** Враг уничтожен; by — чем сбил игрок (очки, комбо, добыча), null — разбился о самолёт. */
  private destroyEnemy(e: Enemy, by: Killer | null) {
    if (!this.enemies.list.includes(e)) return;
    const { x, y } = e.s; // до remove: потом спрайт уничтожен
    const color = ENEMY_COLOR[e.kind];
    const big = e.kind === 'mother';
    this.fx.explode(x, y, color, big ? 60 : e.r >= 20 ? 24 : 14, big ? 380 : 230);
    this.fx.explode(x, y, 0xffffff, big ? 20 : 6, big ? 200 : 120);
    if (big) this.fx.setShake(14);
    sfx.explosion(big);
    this.enemies.remove(e);

    if (!by) return;
    if (e.kind === 'splitter') {
      for (const side of [-1, 1]) {
        const m = this.enemies.spawn('mini');
        m.s.position.set(x + side * 10, y);
        m.s.scale.x = -side; // картинка осколка — левая половина, правому нужна зеркальная
        m.vx = side * ENEMY.mini.splitVx;
      }
    }

    const kill = killScore(e.kind, this.combo);
    this.combo = kill.combo;
    if (kill.multiplierChanged) this.ev.combo(kill.multiplier);
    this.score += kill.points;
    this.ev.score(this.score);
    this.ev.kill(e.kind, by);
    if (big) this.ev.bossDown(e.flawless);
    this.fx.popup(x, y - e.r, `+${kill.points}`, color);

    if (big) {
      for (let k = 0; k < COINS.boss; k++) {
        const a = (k / COINS.boss) * Math.PI * 2;
        this.pickups.spawnCoin(x, y, Math.cos(a) * COINS.scatter, Math.sin(a) * COINS.scatter);
      }
      this.pickups.spawnPowerUp(x, y, bossDrop(this.player.lives, this.dropRng()), randomCapsule(this.dropRng));
      return;
    }
    if (this.dropRng() < COINS.dropChance) this.pickups.spawnCoin(x, y);
    const drop = rollDrop(this.dropRng(), this.festive);
    if (drop) this.pickups.spawnPowerUp(x, y, drop, randomCapsule(this.dropRng));
  }

  // ───────────── бонусы и монеты ─────────────

  private pickCoin(i: number) {
    const { x, y } = this.pickups.coins[i].s;
    this.fx.explode(x, y, COIN_COLOR, 4, 90);
    this.pickups.removeCoin(i);
    this.coinCount++;
  }

  private pickPowerUp(i: number) {
    const { s, kind, weapon } = this.pickups.powerUps[i];
    const { x, y } = s;
    // убираем до применения: бомба может породить новые бонусы
    this.pickups.removePowerUp(i);
    this.score += POWER_UP.points;
    this.ev.score(this.score);
    const p = this.player;
    let label = kind === 'weapon' ? undefined : POWER_UP_LABEL[kind];
    if (kind === 'weapon') {
      if (weapon !== p.weapon.kind) label = WEAPON_LOOK[weapon].label;
      p.weapon = pickWeapon(p.weapon, weapon);
      this.ev.weapon(p.weapon);
    } else if (kind === 'life') {
      p.lives = addLife(p.lives);
      this.ev.lives(p.lives);
    } else if (kind === 'shield') {
      p.setShield(true);
    } else if (kind === 'magnet') {
      p.setMagnet(p.magnetTime);
    } else if (kind === 'gift') {
      this.coinCount += NEW_YEAR.giftCoins;
      this.ev.coins(this.coinCount);
      sfx.coin();
      this.fx.popup(x, y + 6, `МОНЕТЫ +${NEW_YEAR.giftCoins}`, COIN_COLOR);
    } else {
      this.detonateBomb();
    }
    this.fx.popup(x, y - 20, label ? `${label} +${POWER_UP.points}` : `+${POWER_UP.points}`, POPUP_BONUS_COLOR);
    this.ev.powerUp();
    sfx.powerUp();
    this.fx.explode(x, y, kind === 'weapon' ? WEAPON_LOOK[weapon].color : POWER_UP_COLOR[kind], 12, 160);
  }

  /** Бомба: сбивает всех врагов на экране, ранит босса и стирает вражеские пули. */
  private detonateBomb() {
    for (const e of [...this.enemies.list]) {
      if (e.s.y < -e.r) continue; // ещё не вылетел на экран
      if (e.kind === 'mother') {
        e.hp -= POWER_UP.bombBossDamage;
        e.flash = 0.2;
        this.enemies.drawBar(e);
        if (e.hp <= 0) this.destroyEnemy(e, 'bomb');
      } else {
        this.destroyEnemy(e, 'bomb');
      }
    }
    // осколки сплиттеров, появившиеся от взрыва
    for (const e of [...this.enemies.list]) if (e.kind === 'mini') this.destroyEnemy(e, 'bomb');
    this.shots.clearEnemyFire();
    this.fx.flashBomb();
    this.fx.shakeAtLeast(BOMB_SHAKE);
    sfx.explosion(true);
  }

  // ───────────── отладка для e2e-тестов ─────────────

  debugApi(): WorldDebug {
    const pos = (c: Container) => ({ x: c.x, y: c.y });
    const p = this.player;
    return {
      snapshot: () => ({
        w: this.field.w,
        h: this.field.h,
        alive: this.field.alive,
        score: this.score,
        coins: this.coinCount,
        upgrades: { ...this.upgrades },
        skin: this.skin,
        fireInterval: p.fireInterval,
        wave: this.waves.wave,
        lives: p.lives,
        weapon: { ...p.weapon },
        combo: comboMultiplier(this.combo),
        invuln: Math.max(0, p.invuln),
        shield: p.shield,
        magnet: Math.max(0, p.magnet),
        player: pos(p.view),
        enemies: this.enemies.list.map((e) => ({
          kind: e.kind,
          hp: e.hp,
          ...(e.kind === 'mother' ? { attack: bossAttack(e) } : {}),
          ...pos(e.s),
        })),
        powerUps: this.pickups.powerUps.map((u) => ({
          kind: u.kind,
          ...(u.kind === 'weapon' ? { weapon: u.weapon } : {}),
          ...pos(u.s),
        })),
        coinsOnField: this.pickups.coins.map((c) => ({ kind: 'coin', ...pos(c.s) })),
        missiles: this.shots.missiles.map((m) => ({ kind: 'missile', ...pos(m.s) })),
        enemyBullets: this.shots.enemyBullets.length,
        playerBullets: this.shots.bullets.length,
        playerBulletPositions: this.shots.bullets.map((b) => pos(b.s)),
        beam: this.shots.beam && { ...this.shots.beam },
        festive: this.festive,
        seed: this.seed,
        wavePlan: [...this.waves.plan],
        snowflakes: this.snow.count,
      }),
      setFestive: (on) => {
        this.festive = on;
        this.snow.setOn(on);
      },
      setAutoSpawn: (on) => {
        this.autoSpawn = on;
      },
      spawnEnemy: (kind, x, y) => {
        if (!(kind in ENEMY)) throw new Error(`Нет такого врага: ${kind}`);
        const e = this.enemies.spawn(kind as EnemyKind, x);
        e.s.y = y;
      },
      spawnPowerUp: (kind, x, y, capsule = {}) => {
        if (!(kind in POWER_UP.drops)) throw new Error(`Нет такого бонуса: ${kind}`);
        const weapon = capsule.weapon ?? p.weapon.kind;
        if (!(weapon in WEAPONS)) throw new Error(`Нет такого оружия: ${weapon}`);
        this.pickups.spawnPowerUp(x, y, kind as PowerUpKind, {
          weapon: weapon as WeaponKind,
          cycles: capsule.cycles ?? false,
        });
      },
      spawnCoin: (x, y) => this.pickups.spawnCoin(x, y),
      startWave: (n) => {
        this.autoSpawn = true;
        this.waves.start(n);
      },
      spawnFormation: (name) => {
        if (!(name in FORMATIONS) && name !== 'boss') throw new Error(`Нет такого построения: ${name}`);
        this.waves.spawnFormation(name as FormationName);
      },
      setCheats: (cheats) => {
        this.cheats = { ...this.cheats, ...cheats };
      },
      spawnMissile: (x, y) => this.shots.spawnMissile(x, y, Math.PI / 2),
      movePlayer: (x, y) => p.moveTo(x, y),
      crash: (cause = 'bullet') => {
        p.lives = 1;
        p.setShield(false);
        this.cheats.noDamage = false;
        this.damagePlayer(cause as HitCause);
      },
    };
  }
}
