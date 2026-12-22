import * as PIXI from 'pixi.js';
import type { ElementId } from '../data/arcadeData';

/** 0 = pass / normal shot, 1 = perfect shot, 2 = super technique, 3 = captain mega-strike. */
export type KickTier = 0 | 1 | 2 | 3;

type Shape = 'star' | 'streak' | 'ring' | 'clod' | ElementId;
type Draw = (ctx: CanvasRenderingContext2D) => void;

/** White shapes are tinted at use; the element pieces carry their own colors. */
const SHAPES: Record<Shape, [number, number, Draw]> = {
  star: [96, 96, (ctx) => {
    const g = ctx.createRadialGradient(48, 48, 0, 48, 48, 46);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.35, 'rgba(255, 255, 255, 0.55)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 11 : i % 4 ? 30 : 46;
      ctx.lineTo(48 + Math.cos(a) * r, 48 + Math.sin(a) * r);
    }
    ctx.fill();
  }],
  streak: [64, 10, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(1, 'rgba(255, 255, 255, 1)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.lineTo(56, 0.5);
    ctx.quadraticCurveTo(64, 5, 56, 9.5);
    ctx.fill();
  }],
  ring: [96, 96, (ctx) => {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(48, 48, 40, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.stroke();
  }],
  clod: [16, 16, (ctx) => {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (const [x, y] of [[2, 6], [7, 1], [13, 4], [15, 10], [9, 15], [3, 12]] as const) ctx.lineTo(x, y);
    ctx.fill();
  }],
  fire: [48, 48, (ctx) => {
    for (const [r, c] of [[20, '#e8380d'], [14, '#ff8a1f'], [8, '#ffe27a']] as const) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(24, 26 - r * 1.25);
      ctx.bezierCurveTo(24 + r * 1.1, 26 - r * 0.2, 24 + r * 0.9, 26 + r * 0.9, 24, 26 + r * 0.95);
      ctx.bezierCurveTo(24 - r * 0.9, 26 + r * 0.9, 24 - r * 1.1, 26 - r * 0.2, 24, 26 - r * 1.25);
      ctx.fill();
    }
  }],
  ice: [48, 48, (ctx) => {
    for (const [pts, c] of [
      [[24, 3, 34, 22, 24, 45, 14, 22], '#7fd4fb'],
      [[24, 3, 24, 45, 14, 22], '#e9fbff'],
      [[24, 3, 34, 22, 24, 22], '#bcecff'],
    ] as const) {
      ctx.fillStyle = c;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!);
      ctx.fill();
    }
  }],
  wind: [48, 48, (ctx) => {
    ctx.lineCap = 'round';
    for (const [w, c] of [[7, '#ef6db1'], [3, '#fff']] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * Math.PI * 2.6;
        ctx.lineTo(24 + Math.cos(a) * (3 + i * 0.42), 24 + Math.sin(a) * (3 + i * 0.42));
      }
      ctx.stroke();
    }
  }],
  thunder: [48, 48, (ctx) => {
    ctx.lineJoin = 'miter';
    for (const [w, c] of [[8, '#12b5e0'], [3.5, '#f2feff']] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      for (const [x, y] of [[8, 5], [24, 19], [15, 25], [33, 32], [27, 36], [41, 45]] as const) ctx.lineTo(x, y);
      ctx.stroke();
    }
  }],
};

const textures = new Map<Shape, PIXI.Texture>();
function shapeTexture(shape: Shape): PIXI.Texture {
  let t = textures.get(shape);
  if (!t) {
    const [w, h, draw] = SHAPES[shape];
    const c = document.createElement('canvas');
    c.width = w * 2;
    c.height = h * 2;
    const ctx = c.getContext('2d')!;
    ctx.scale(2, 2);
    draw(ctx);
    t = PIXI.Texture.from(c, { resolution: 2, mipmap: PIXI.MIPMAP_MODES.ON });
    textures.set(shape, t);
  }
  return t;
}

interface Bit {
  sp: PIXI.Sprite;
  vx: number;
  vy: number;
  gravity: number;
  spin: number;
  life: number;
  max: number;
  from: number;
  to: number;
  squeeze: number;
}

export interface BallTrailState {
  x: number;
  y: number;
  z: number;
  speed: number;
  tier: KickTier;
  color: number;
  element: ElementId;
  /** Rivals inside this radius get stunned (0 = none). */
  stunRadius: number;
}

const TRAIL_MIN_SPEED = 330;

/**
 * Everything about a strike that the player should read at a glance:
 * where it was hit (flash), where it goes (cone + ribbon), how hard (size) and which element (pieces).
 */
export class KickFx {
  /** Sits under the players, so trails never hide them. */
  public readonly back = new PIXI.Container();
  public readonly front = new PIXI.Container();
  /** Flat comet tail; the 3D view draws its own and hides this one. */
  public readonly ribbon = new PIXI.Graphics();
  private readonly stunRing = new PIXI.Sprite(shapeTexture('ring'));
  private bits: Bit[] = [];
  private path: { x: number; y: number; age: number }[] = [];
  private look = { color: 0xffffff, tier: 0 as KickTier };
  private emitAcc = 0;
  private clock = 0;

  constructor() {
    this.stunRing.anchor.set(0.5);
    this.stunRing.visible = false;
    this.back.addChild(this.stunRing, this.ribbon);
  }

  private add(shape: Shape, x: number, y: number, o: Partial<Omit<Bit, 'sp'>> & { tint?: number; rotation?: number; under?: boolean }): void {
    const sp = new PIXI.Sprite(shapeTexture(shape));
    sp.anchor.set(0.5);
    sp.position.set(x, y);
    sp.tint = o.tint ?? 0xffffff;
    sp.rotation = o.rotation ?? 0;
    (o.under ? this.back : this.front).addChild(sp);
    const life = o.life ?? 0.25;
    const bit: Bit = {
      sp, life, max: life,
      vx: o.vx ?? 0, vy: o.vy ?? 0, gravity: o.gravity ?? 0, spin: o.spin ?? 0,
      from: o.from ?? 1, to: o.to ?? 0, squeeze: o.squeeze ?? 1,
    };
    sp.scale.set(bit.from * bit.squeeze, bit.from);
    this.bits.push(bit);
  }

  /** Foot meets ball at (x, y), sending it along (dx, dy). */
  public kick(x: number, y: number, dx: number, dy: number, tier: KickTier, color: number, element: ElementId, dust: number[]): void {
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ang = Math.atan2(uy, ux);
    const spread = (w: number) => ang + (Math.random() - 0.5) * w;

    if (tier > 0) this.add('star', x, y, { tint: color, life: 0.24, from: 0.5, to: 1.1 + tier * 0.3, rotation: ang });
    this.add('star', x, y, { life: 0.12, from: 0.35, to: 0.6 + tier * 0.22, rotation: ang });

    // Air rings pushed out along the shot, seen edge-on: they point where the ball goes.
    for (let i = 0; i < tier; i++) {
      this.add('ring', x + ux * (14 + i * 26), y + uy * (14 + i * 26), {
        tint: i % 2 ? 0xffffff : color, rotation: ang, squeeze: 0.34, life: 0.26 + i * 0.07,
        from: 0.2, to: 0.65 + i * 0.22, vx: ux * 130, vy: uy * 130,
      });
    }
    for (let i = 0; i < 4 + tier * 4; i++) {
      const a = spread(0.75);
      const v = 260 + Math.random() * (220 + tier * 130);
      this.add('streak', x + ux * 10, y + uy * 10, {
        tint: i % 2 ? color : 0xffffff, rotation: a, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: 0.14 + Math.random() * 0.14, from: 0.55 + tier * 0.12, to: 0.2,
      });
    }
    // Turf / crumbs torn off by the boot fly backwards.
    for (let i = 0; i < 5 + tier * 3; i++) {
      const a = spread(1.5) + Math.PI;
      const v = 60 + Math.random() * 130;
      this.add('clod', x, y + 7, {
        tint: dust[i % dust.length], vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, gravity: 520,
        spin: (Math.random() - 0.5) * 16, life: 0.32 + Math.random() * 0.2, from: 0.35 + Math.random() * 0.4, to: 0.15,
      });
    }
    if (tier >= 2) {
      for (let i = 0; i < 8 + tier * 3; i++) this.piece(element, x, y, spread(2.2), 120 + Math.random() * 260, 1);
    }
  }

  private piece(element: ElementId, x: number, y: number, dir: number, speed: number, size: number): void {
    const s = size * (0.45 + Math.random() * 0.35);
    const motion = { vx: Math.cos(dir) * speed, vy: Math.sin(dir) * speed, under: true };
    if (element === 'fire') this.add('fire', x, y, { ...motion, gravity: -260, life: 0.34, from: s, to: 0.08, rotation: (Math.random() - 0.5) * 0.7 });
    else if (element === 'ice') this.add('ice', x, y, { ...motion, gravity: 240, life: 0.42, from: s * 0.8, to: 0.12, spin: (Math.random() - 0.5) * 9, rotation: Math.random() * 6 });
    else if (element === 'wind') this.add('wind', x, y, { ...motion, life: 0.36, from: s * 0.5, to: s * 1.1, spin: 15 });
    else this.add('thunder', x, y, { life: 0.13, from: s * 1.1, to: s * 0.8, rotation: Math.random() * 6, under: true });
  }

  /** One element piece left behind by a flying ball. */
  public shed(element: ElementId, x: number, y: number): void {
    this.piece(element, x + (Math.random() - 0.5) * 12, y + (Math.random() - 0.5) * 12, Math.random() * 6.28, 30, 0.85);
  }

  /** Pass `null` whenever the ball is held, hidden or not in play: the ribbon then fades by itself. */
  public update(dt: number, ball: BallTrailState | null): void {
    this.clock += dt;
    for (const p of this.path) p.age += dt;

    if (ball && ball.speed > TRAIL_MIN_SPEED) {
      const y = ball.y - ball.z;
      const last = this.path[this.path.length - 1];
      if (last && Math.hypot(last.x - ball.x, last.y - y) > 140) this.path = []; // teleported (kick-off)
      this.path.push({ x: ball.x, y, age: 0 });
      this.look = { color: ball.tier ? ball.color : 0xffffff, tier: ball.tier };
      this.emitAcc += ball.tier ? dt : 0;
      while (this.emitAcc > 0.018) {
        this.emitAcc -= 0.018;
        this.shed(ball.element, ball.x, y);
      }
    }
    const maxAge = 0.16 + this.look.tier * 0.07;
    this.path = this.path.filter((p) => p.age < maxAge);
    this.drawRibbon(maxAge);

    this.stunRing.visible = Boolean(ball && ball.stunRadius > 0);
    if (ball && this.stunRing.visible) {
      this.stunRing.position.set(ball.x, ball.y);
      this.stunRing.tint = ball.color;
      this.stunRing.alpha = 0.5 + Math.sin(this.clock * 22) * 0.2;
      this.stunRing.scale.set(ball.stunRadius / 40);
    }

    this.bits = this.bits.filter((b) => {
      b.life -= dt;
      if (b.life <= 0) {
        b.sp.destroy();
        return false;
      }
      const t = b.life / b.max;
      const s = b.to + (b.from - b.to) * t;
      b.vy += b.gravity * dt;
      b.sp.x += b.vx * dt;
      b.sp.y += b.vy * dt;
      b.sp.rotation += b.spin * dt;
      b.sp.scale.set(s * b.squeeze, s);
      b.sp.alpha = Math.min(1, t * 1.8);
      return true;
    });
  }

  /** Tapered comet tail: colored outside, white core. */
  private drawRibbon(maxAge: number): void {
    const g = this.ribbon;
    g.clear();
    const { color, tier } = this.look;
    const layers: [number, number, number][] = tier
      ? [[11 + tier * 2.5, color, 0.6], [5 + tier, 0xffffff, 0.8]]
      : [[7, 0xffffff, 0.5]];
    for (const [width, tint, alpha] of layers) {
      for (let i = 1; i < this.path.length; i++) {
        const a = this.path[i - 1]!;
        const b = this.path[i]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.5) continue;
        const nx = -(b.y - a.y) / len;
        const ny = (b.x - a.x) / len;
        const wa = width * (1 - a.age / maxAge);
        const wb = width * (1 - b.age / maxAge);
        g.beginFill(tint, alpha * (1 - b.age / maxAge));
        g.drawPolygon([a.x + nx * wa, a.y + ny * wa, b.x + nx * wb, b.y + ny * wb, b.x - nx * wb, b.y - ny * wb, a.x - nx * wa, a.y - ny * wa]);
        g.endFill();
      }
    }
  }
}
