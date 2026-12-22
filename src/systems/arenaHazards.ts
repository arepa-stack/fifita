import * as PIXI from 'pixi.js';
import { P } from '../render/palette';
import { FIELD_H, FIELD_W, GOAL_H, HALF_H, HALF_W, type MapThemeId } from '../render/stadiumView';

export type HazardKind = 'burner' | 'fruit_drop' | 'ice_patch' | 'cyber_laser';

export interface ActiveHazard {
  kind: HazardKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  length?: number;
  warnTimer: number;
  activeTimer: number;
  triggeredBurst: boolean;
  cont: PIXI.Container;
  g: PIXI.Graphics;
}

export interface FenceFlash {
  x: number;
  y: number;
  horizontal: boolean;
  timer: number;
}

export interface HazardPlayerTarget {
  x: number;
  y: number;
  vx: number;
  vy: number;
  stunTimer: number;
  hasShield: boolean;
  team: 'home' | 'away';
}

export interface HazardBallTarget {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hasOwner: boolean;
}

export interface HazardCallbacks {
  onPlayerZapped: (playerIdx: number, reason: string, color: number) => void;
  onBallIgnited: (color: number) => void;
  onShockwave: (x: number, y: number, color: number, scale: number) => void;
}

export class ArenaHazardSystem {
  public enabled = true;
  public hazards: ActiveHazard[] = [];
  public fenceFlashes: FenceFlash[] = [];
  private spawnTimer = 4.2;
  private fenceG: PIXI.Graphics | null = null;
  private hazardLayer: PIXI.Container | null = null;

  public get active(): readonly Readonly<{ kind: string; x: number; y: number; radius: number; warnTimer: number; activeTimer: number }>[] {
    return this.hazards;
  }

  public mount(pitchLayer: PIXI.Container, fxLayer: PIXI.Container): void {
    this.clear();
    this.fenceG = new PIXI.Graphics();
    pitchLayer.addChild(this.fenceG);

    this.hazardLayer = new PIXI.Container();
    pitchLayer.addChild(this.hazardLayer);
    // Keep reference to fxLayer if needed
    void fxLayer;
  }

  public clear(): void {
    for (const h of this.hazards) {
      if (h.cont.parent) h.cont.parent.removeChild(h.cont);
    }
    this.hazards = [];
    this.fenceFlashes = [];
    this.spawnTimer = 3.8;
    if (this.fenceG) {
      if (this.fenceG.parent) this.fenceG.parent.removeChild(this.fenceG);
      this.fenceG = null;
    }
    if (this.hazardLayer) {
      if (this.hazardLayer.parent) this.hazardLayer.parent.removeChild(this.hazardLayer);
      this.hazardLayer = null;
    }
  }

  public resetMatch(theme: MapThemeId): void {
    for (const h of this.hazards) {
      if (h.cont.parent) h.cont.parent.removeChild(h.cont);
    }
    this.hazards = [];
    this.fenceFlashes = [];
    this.spawnTimer = 3.2;

    if (this.enabled && theme === 'despensa') {
      // Spawn two permanent/long-lived ice patches in Cámara Fría
      this.spawnIcePatch(-190, -110);
      this.spawnIcePatch(190, 110);
    }
  }

  public recordFenceZap(x: number, y: number, horizontal: boolean): void {
    this.fenceFlashes.push({ x, y, horizontal, timer: 0.45 });
  }

  private spawnIcePatch(x: number, y: number): void {
    if (!this.hazardLayer) return;
    const cont = new PIXI.Container();
    const g = new PIXI.Graphics();
    cont.addChild(g);
    cont.position.set(x, y);
    this.hazardLayer.addChild(cont);
    this.hazards.push({
      kind: 'ice_patch',
      x,
      y,
      vx: 0,
      vy: 0,
      radius: 78,
      warnTimer: 0,
      activeTimer: 22,
      triggeredBurst: true,
      cont,
      g,
    });
  }

  private spawnBiomeHazard(theme: MapThemeId): void {
    if (!this.hazardLayer || !this.enabled) return;
    if (this.hazards.length >= 3) return;

    const cont = new PIXI.Container();
    const g = new PIXI.Graphics();
    cont.addChild(g);

    const rx = (Math.random() - 0.5) * (FIELD_W - 340);
    const ry = (Math.random() - 0.5) * (FIELD_H - 180);
    cont.position.set(rx, ry);
    this.hazardLayer.addChild(cont);

    if (theme === 'clasica') {
      this.hazards.push({
        kind: 'burner',
        x: rx,
        y: ry,
        vx: 0,
        vy: 0,
        radius: 62,
        warnTimer: 1.6,
        activeTimer: 2.4,
        triggeredBurst: false,
        cont,
        g,
      });
    } else if (theme === 'selva') {
      this.hazards.push({
        kind: 'fruit_drop',
        x: rx,
        y: ry,
        vx: 0,
        vy: 0,
        radius: 68,
        warnTimer: 1.45,
        activeTimer: 0.65,
        triggeredBurst: false,
        cont,
        g,
      });
    } else if (theme === 'despensa') {
      this.hazards.push({
        kind: 'ice_patch',
        x: rx,
        y: ry,
        vx: 0,
        vy: 0,
        radius: 76,
        warnTimer: 1.1,
        activeTimer: 10.0,
        triggeredBurst: false,
        cont,
        g,
      });
    } else {
      // Cyberpunk sweeping laser beam!
      const startY = -HALF_H + 90;
      cont.position.set(rx * 0.6, startY);
      this.hazards.push({
        kind: 'cyber_laser',
        x: rx * 0.6,
        y: startY,
        vx: 0,
        vy: 145,
        radius: 24,
        length: 150,
        warnTimer: 1.2,
        activeTimer: 3.4,
        triggeredBurst: false,
        cont,
        g,
      });
    }
  }

  public update(
    dt: number,
    theme: MapThemeId,
    players: HazardPlayerTarget[],
    ball: HazardBallTarget | null,
    cb: HazardCallbacks,
  ): void {
    this.drawElectrifiedFence(dt, theme);

    if (!this.enabled) {
      if (this.hazards.length > 0) {
        for (const h of this.hazards) {
          if (h.cont.parent) h.cont.parent.removeChild(h.cont);
        }
        this.hazards = [];
      }
      return;
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnBiomeHazard(theme);
      this.spawnTimer = 5.4 + Math.random() * 3.2;
    }

    const now = performance.now() * 0.001;

    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i]!;
      const g = h.g;
      g.clear();

      if (h.warnTimer > 0) {
        h.warnTimer -= dt;
        const blink = 0.45 + 0.45 * Math.abs(Math.sin(now * 10));
        if (h.kind === 'cyber_laser') {
          const halfLen = (h.length ?? 140) * 0.5;
          g.lineStyle(2.5, 0x00f0ff, blink);
          g.moveTo(-halfLen, 0);
          g.lineTo(halfLen, 0);
          g.beginFill(0xff2a85, blink);
          g.drawCircle(-halfLen, 0, 7);
          g.drawCircle(halfLen, 0, 7);
          g.endFill();
        } else if (h.kind === 'fruit_drop') {
          // Expanding dark drop shadow before giant tropical fruit crashes!
          const prog = 1 - Math.max(0, h.warnTimer / 1.45);
          g.beginFill(P.ink, 0.25 + prog * 0.35);
          g.drawEllipse(0, 0, h.radius * (0.35 + prog * 0.65), h.radius * 0.55 * (0.35 + prog * 0.65));
          g.endFill();
          g.lineStyle(3, P.orangeLight, blink);
          g.drawEllipse(0, 0, h.radius, h.radius * 0.62);
        } else {
          const col = h.kind === 'burner' ? 0xff6b00 : 0x38bdf8;
          g.lineStyle(3, col, blink);
          g.beginFill(col, 0.12 * blink);
          g.drawEllipse(0, 0, h.radius, h.radius * 0.62);
          g.endFill();
        }
        continue;
      }

      // Transition into active state
      if (!h.triggeredBurst) {
        h.triggeredBurst = true;
        if (h.kind === 'burner') {
          cb.onShockwave(h.x, h.y, 0xff6b00, 1.9);
        } else if (h.kind === 'fruit_drop') {
          cb.onShockwave(h.x, h.y, P.greenLight, 2.4);
          // Fruit impact knocks nearby players & bounces loose ball!
          players.forEach((p, idx) => {
            const d = Math.hypot(p.x - h.x, p.y - h.y);
            if (d < h.radius + 18 && !p.hasShield && p.stunTimer <= 0) {
              cb.onPlayerZapped(idx, '🍍 ¡COCO SALVAJE!', P.orangeLight);
            }
          });
          if (ball && !ball.hasOwner && Math.hypot(ball.x - h.x, ball.y - h.y) < h.radius + 20) {
            const ang = Math.atan2(ball.y - h.y, ball.x - h.x);
            ball.vx += Math.cos(ang) * 420;
            ball.vy += Math.sin(ang) * 420;
            ball.vz = 155;
          }
        } else if (h.kind === 'ice_patch') {
          cb.onShockwave(h.x, h.y, 0x7dd3fc, 1.7);
        }
      }

      h.activeTimer -= dt;
      if (h.activeTimer <= 0) {
        if (h.cont.parent) h.cont.parent.removeChild(h.cont);
        this.hazards.splice(i, 1);
        continue;
      }

      // Render & apply active hazard physics
      if (h.kind === 'burner') {
        const flicker = 0.86 + Math.sin(now * 24 + i) * 0.14;
        g.lineStyle(3, P.ink, 0.85);
        g.beginFill(0x7c2d12, 0.72);
        g.drawEllipse(0, 0, h.radius, h.radius * 0.62);
        g.endFill();

        g.lineStyle(3, 0xffea00, 0.9);
        g.beginFill(0xff5500, 0.58 * flicker);
        g.drawEllipse(0, 0, h.radius * 0.84 * flicker, h.radius * 0.52 * flicker);
        g.endFill();

        // Burner flame tongues
        for (let k = 0; k < 5; k++) {
          const a = now * 5 + (k * Math.PI * 2) / 5;
          const fx = Math.cos(a) * h.radius * 0.52;
          const fy = Math.sin(a) * h.radius * 0.3;
          g.beginFill(0xffea00, 0.85);
          g.drawCircle(fx, fy - 4, 7 + Math.sin(now * 18 + k) * 2.5);
          g.endFill();
        }

        players.forEach((p, idx) => {
          if (p.stunTimer <= 0 && !p.hasShield && Math.hypot(p.x - h.x, (p.y - h.y) * 1.45) < h.radius * 0.88) {
            cb.onPlayerZapped(idx, '🔥 ¡QUEMADOR WOK!', 0xff6b00);
          }
        });
        if (ball && !ball.hasOwner && ball.z < 38 && Math.hypot(ball.x - h.x, (ball.y - h.y) * 1.45) < h.radius) {
          cb.onBallIgnited(0xff6b00);
        }
      } else if (h.kind === 'fruit_drop') {
        // Bouncing giant pineapple/watermelon crater on the turf!
        const fade = Math.min(1, h.activeTimer / 0.4);
        g.lineStyle(3, P.ink, 0.85 * fade);
        g.beginFill(0xfacc15, 0.88 * fade);
        g.drawCircle(0, -10 * fade, 24);
        g.endFill();
        g.beginFill(0x22c55e, 0.9 * fade);
        g.drawPolygon([-10, -28, 0, -44, 10, -28]);
        g.endFill();
      } else if (h.kind === 'ice_patch') {
        const alpha = Math.min(0.62, h.activeTimer * 0.3);
        g.lineStyle(2.5, 0xe0f2fe, alpha * 1.2);
        g.beginFill(0x38bdf8, alpha * 0.55);
        g.drawEllipse(0, 0, h.radius, h.radius * 0.62);
        g.endFill();
        g.lineStyle(2, 0xffffff, alpha * 0.9);
        g.moveTo(-h.radius * 0.45, -8);
        g.lineTo(-8, 10);
        g.moveTo(12, -14);
        g.lineTo(h.radius * 0.42, 6);

        // Players sliding over ice patch get sudden slick drift boost!
        players.forEach((p) => {
          if (Math.hypot(p.x - h.x, (p.y - h.y) * 1.45) < h.radius) {
            p.vx *= 1.055;
            p.vy *= 1.055;
          }
        });
      } else if (h.kind === 'cyber_laser') {
        h.y += h.vy * dt;
        if (h.y > HALF_H - 75 || h.y < -HALF_H + 75) {
          h.vy *= -1;
        }
        h.cont.position.set(h.x, h.y);

        const halfLen = (h.length ?? 150) * 0.5;
        g.lineStyle(8, 0x00f0ff, 0.28);
        g.moveTo(-halfLen, 0);
        g.lineTo(halfLen, 0);
        g.lineStyle(3.2, 0xffffff, 0.95);
        g.moveTo(-halfLen, 0);
        g.lineTo(halfLen, 0);

        g.lineStyle(2.5, P.ink, 0.9);
        g.beginFill(0xff2a85, 0.95);
        g.drawCircle(-halfLen, 0, 9);
        g.drawCircle(halfLen, 0, 9);
        g.endFill();

        players.forEach((p, idx) => {
          if (
            p.stunTimer <= 0 &&
            !p.hasShield &&
            Math.abs(p.x - h.x) < halfLen + 14 &&
            Math.abs(p.y - h.y) < 22
          ) {
            cb.onPlayerZapped(idx, '⚡ ¡LÁSER PEM!', 0x00f0ff);
          }
        });
      }
    }
  }

  private drawElectrifiedFence(dt: number, theme: MapThemeId): void {
    if (!this.fenceG) return;
    const g = this.fenceG;
    g.clear();

    const fenceColor =
      theme === 'cyberpunk'
        ? 0x00f0ff
        : theme === 'despensa'
          ? 0x7dd3fc
          : theme === 'selva'
            ? 0xa3e635
            : 0xfacc15;

    const pulse = 0.35 + 0.2 * Math.sin(performance.now() * 0.008);

    // Subtle electrified rail glow along top, bottom, and non-goal endlines (Mario Strikers style!)
    g.lineStyle(3, fenceColor, pulse);
    // Top & Bottom rails
    g.moveTo(-HALF_W + 14, -HALF_H + 5);
    g.lineTo(HALF_W - 14, -HALF_H + 5);
    g.moveTo(-HALF_W + 14, HALF_H - 5);
    g.lineTo(HALF_W - 14, HALF_H - 5);

    // Left & Right non-goal walls
    const goalHalf = GOAL_H / 2 + 8;
    g.moveTo(-HALF_W + 5, -HALF_H + 12);
    g.lineTo(-HALF_W + 5, -goalHalf);
    g.moveTo(-HALF_W + 5, goalHalf);
    g.lineTo(-HALF_W + 5, HALF_H - 12);

    g.moveTo(HALF_W - 5, -HALF_H + 12);
    g.lineTo(HALF_W - 5, -goalHalf);
    g.moveTo(HALF_W - 5, goalHalf);
    g.lineTo(HALF_W - 5, HALF_H - 12);

    // Active Electric Fence Impact Arcs!
    for (let i = this.fenceFlashes.length - 1; i >= 0; i--) {
      const f = this.fenceFlashes[i]!;
      f.timer -= dt;
      if (f.timer <= 0) {
        this.fenceFlashes.splice(i, 1);
        continue;
      }
      const a = Math.min(1, f.timer / 0.45);
      g.lineStyle(4, 0xffffff, a);
      for (let seg = -3; seg <= 3; seg++) {
        const jx = (Math.random() - 0.5) * 14;
        const jy = (Math.random() - 0.5) * 14;
        if (f.horizontal) {
          const sx = f.x + seg * 18;
          if (seg === -3) g.moveTo(sx, f.y);
          else g.lineTo(sx + jx, f.y + jy);
        } else {
          const sy = f.y + seg * 18;
          if (seg === -3) g.moveTo(f.x, sy);
          else g.lineTo(f.x + jx, sy + jy);
        }
      }
    }
  }
}
