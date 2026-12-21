import { Sprite, type Container, type Texture } from 'pixi.js';

// Оформление снега: сколько снежинок, как быстро падают и качаются
const FLAKES = 60;
const FALL = [25, 70]; // px/с, дальние медленнее
const SWAY = 18; // размах покачивания, px
const ALPHA = [0.35, 0.9];
const SCALE = [0.5, 1.2];

interface Flake {
  s: Sprite;
  speed: number;
  phase: number;
  baseX: number;
}

const lerp = ([a, b]: number[], t: number) => a + (b - a) * t;

/** Новогодний снег поверх звёзд — только оформление. Пока выключен, снежинок нет. */
export class Snow {
  private flakes: Flake[] = [];
  private t = 0;
  private w = 0;
  private h = 0;

  private texture: Texture;
  private layer: Container;

  constructor(texture: Texture, layer: Container) {
    this.texture = texture;
    this.layer = layer;
  }

  get count() {
    return this.flakes.length;
  }

  setOn(on: boolean) {
    if (on === this.flakes.length > 0) return;
    if (!on) {
      for (const f of this.flakes) f.s.destroy();
      this.flakes = [];
      return;
    }
    for (let i = 0; i < FLAKES; i++) {
      const depth = Math.random();
      const s = new Sprite(this.texture);
      s.anchor.set(0.5);
      s.alpha = lerp(ALPHA, depth);
      s.scale.set(lerp(SCALE, depth));
      const baseX = Math.random() * this.w;
      s.position.set(baseX, Math.random() * this.h);
      this.layer.addChild(s);
      this.flakes.push({ s, speed: lerp(FALL, depth), phase: Math.random() * Math.PI * 2, baseX });
    }
  }

  resize(w: number, h: number) {
    const fresh = this.w === 0;
    this.w = w;
    this.h = h;
    if (fresh) for (const f of this.flakes) {
      f.baseX = Math.random() * w;
      f.s.y = Math.random() * h;
    }
  }

  update(dt: number, speed: number) {
    this.t += dt;
    for (const f of this.flakes) {
      f.s.y += f.speed * speed * dt;
      if (f.s.y > this.h + 6) {
        f.s.y = -6;
        f.baseX = Math.random() * this.w;
      }
      f.s.x = f.baseX + Math.sin(this.t * 1.3 + f.phase) * SWAY;
    }
  }
}
