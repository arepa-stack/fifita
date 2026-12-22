import * as PIXI from 'pixi.js';
import { P } from './palette';

export const BALL_R = 13.5;

type Vec3 = [number, number, number];

const norm = ([x, y, z]: Vec3): Vec3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Classic 32-panel ball (truncated icosahedron): 12 pentagons plus the 30 seams joining them. */
function buildPanels(): { pentagons: Vec3[][]; seams: Vec3[][] } {
  const g = (1 + Math.sqrt(5)) / 2;
  const ico: Vec3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-g, g]) ico.push(norm([0, a, b]), norm([a, b, 0]), norm([b, 0, a]));
  }
  const cut = (a: Vec3, b: Vec3): Vec3 =>
    norm([a[0] * 2 + b[0], a[1] * 2 + b[1], a[2] * 2 + b[2]]);

  const seams: Vec3[][] = [];
  const pentagons = ico.map((c, i) => {
    const near = ico.filter((o) => o !== c && dot(o, c) > 0.4);
    near.forEach((o) => ico.indexOf(o) > i && seams.push([cut(c, o), cut(o, c)]));
    const u = norm(cross(c, near[0]!));
    const w = cross(c, u);
    return near
      .map((o) => ({ p: cut(c, o), a: Math.atan2(dot(o, w), dot(o, u)) }))
      .sort((m, n) => m.a - n.a)
      .map((m) => m.p);
  });
  return { pentagons, seams };
}

/** Keeps the half facing the camera (z > 0), cutting outlines exactly at the ball's rim. */
function clipFront(pts: Vec3[], closed: boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    if (a[2] >= 0) out.push(a[0] * BALL_R, a[1] * BALL_R);
    if (!closed && i === pts.length - 1) break;
    const b = pts[(i + 1) % pts.length]!;
    if (a[2] >= 0 !== b[2] >= 0) {
      const t = a[2] / (a[2] - b[2]);
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const l = Math.hypot(x, y) || 1;
      out.push((x / l) * BALL_R, (y / l) * BALL_R);
    }
  }
  return out;
}

/** Light stays fixed (top-left) while the panels turn underneath: that is what sells the volume. */
function shadingTexture(): PIXI.Texture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const m = size / 2;
  const r = m - 6;
  ctx.beginPath();
  ctx.arc(m, m, r, 0, Math.PI * 2);
  const body = ctx.createRadialGradient(m - r * 0.35, m - r * 0.45, r * 0.15, m - r * 0.1, m - r * 0.15, r * 1.2);
  body.addColorStop(0, 'rgba(20, 18, 40, 0)');
  body.addColorStop(0.5, 'rgba(20, 18, 40, 0.1)');
  body.addColorStop(1, 'rgba(20, 18, 40, 0.68)');
  ctx.fillStyle = body;
  ctx.fill();
  const shine = ctx.createRadialGradient(m - r * 0.38, m - r * 0.48, 0, m - r * 0.38, m - r * 0.48, r * 0.42);
  shine.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
  shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = shine;
  ctx.fill();
  ctx.strokeStyle = 'rgba(43, 20, 48, 0.9)';
  ctx.lineWidth = 7;
  ctx.stroke();
  return PIXI.Texture.from(c, { mipmap: PIXI.MIPMAP_MODES.ON });
}

/** A soccer ball whose panels are really rotated in 3D and re-projected. */
export class SoccerBallView extends PIXI.Container {
  private readonly panels = buildPanels();
  private readonly g = new PIXI.Graphics();
  /** Angular velocity in rad/s. Screen axes: x right, y down, z toward the camera. */
  private spin: Vec3 = [0, 0, 0];

  constructor() {
    super();
    const shade = new PIXI.Sprite(shadingTexture());
    shade.anchor.set(0.5);
    shade.width = shade.height = (BALL_R * 2 * 128) / 116;
    this.addChild(this.g, shade);
    this.turn(0.5, 0.35, 0.2); // avoid a perfectly symmetric first pose
    this.redraw();
  }

  /**
   * Rolls so the visible face travels along (vx, vy), in px/s. `grip` is how fast the spin catches
   * up with a new direction: high on the ground, low in the air. `sideSpin` twists it for curl.
   */
  public roll(vx: number, vy: number, sideSpin: number, grip: number, dt: number): void {
    // Past ~20 rad/s the panels strobe and seem to stand still or turn backwards at 60 fps.
    const k = Math.min(1 / BALL_R, 20 / (Math.hypot(vx, vy) || 1));
    const target: Vec3 = [-vy * k, vx * k, sideSpin];
    const blend = 1 - Math.exp(-grip * dt);
    this.spin = this.spin.map((s, i) => s + (target[i]! - s) * blend) as Vec3;
    if (Math.hypot(...this.spin) < 0.05) return;
    this.turn(this.spin[0] * dt, this.spin[1] * dt, this.spin[2] * dt);
    this.redraw();
  }

  /** Rodrigues rotation of every panel vertex by the given rotation vector. */
  private turn(rx: number, ry: number, rz: number): void {
    const angle = Math.hypot(rx, ry, rz);
    if (angle < 1e-6) return;
    const axis: Vec3 = [rx / angle, ry / angle, rz / angle];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (const shape of [...this.panels.pentagons, ...this.panels.seams]) {
      for (const p of shape) {
        const c = cross(axis, p);
        const d = dot(axis, p) * (1 - cos);
        const q = norm([
          p[0] * cos + c[0] * sin + axis[0] * d,
          p[1] * cos + c[1] * sin + axis[1] * d,
          p[2] * cos + c[2] * sin + axis[2] * d,
        ]);
        p[0] = q[0];
        p[1] = q[1];
        p[2] = q[2];
      }
    }
  }

  private redraw(): void {
    const g = this.g;
    g.clear();
    g.beginFill(0xfbfaf6);
    g.drawCircle(0, 0, BALL_R);
    g.endFill();
    g.lineStyle(1, 0x8d8a96, 0.85);
    for (const s of this.panels.seams) {
      const l = clipFront(s, false);
      if (l.length === 4) g.moveTo(l[0]!, l[1]!).lineTo(l[2]!, l[3]!);
    }
    g.lineStyle({ width: 0.8, color: P.ink, join: PIXI.LINE_JOIN.ROUND });
    for (const p of this.panels.pentagons) {
      const poly = clipFront(p, true);
      if (poly.length < 6) continue;
      g.beginFill(0x1d1a26);
      g.drawPolygon(poly);
      g.endFill();
    }
  }
}
