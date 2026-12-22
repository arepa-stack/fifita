import * as PIXI from 'pixi.js';
import { ELEMENTS, type ElementId } from '../data/arcadeData';
import { P } from '../render/palette';
import { GOAL_H, HALF_H, HALF_W } from '../render/stadiumView';

export type StyleRank = 'C' | 'B' | 'A' | 'S' | 'SS';

export interface ComboAndChargeState {
  comboCount: number;
  comboTimer: number;
  ballChargeLevel: number; // 0 (white) -> 1 (purple) -> 2 (pink) -> 3 (golden fire!)
  slowMoTimer: number;
  timeScale: number;
  totalDuelsWon: number;
  totalTrickPoints: number;
}

export function createComboState(): ComboAndChargeState {
  return {
    comboCount: 0,
    comboTimer: 0,
    ballChargeLevel: 0,
    slowMoTimer: 0,
    timeScale: 1,
    totalDuelsWon: 0,
    totalTrickPoints: 0,
  };
}

export function getBallChargeColor(level: number): number {
  if (level >= 3) return 0xfacc15; // Blazing Golden Charged (Mario Strikers white/gold!)
  if (level === 2) return 0xff2a85; // Hot Neon Magenta
  if (level === 1) return 0xa855f7; // Charged Violet
  return 0xffffff;
}

export function getBallChargeMultiplier(level: number): number {
  if (level >= 3) return 1.38;
  if (level === 2) return 1.24;
  if (level === 1) return 1.12;
  return 1.0;
}

export function getStyleRank(combo: number): StyleRank {
  if (combo >= 7) return 'SS';
  if (combo >= 5) return 'S';
  if (combo >= 3) return 'A';
  if (combo >= 2) return 'B';
  return 'C';
}

export function addComboAction(
  st: ComboAndChargeState,
  points: number,
  chargeGain = 1,
): { rank: StyleRank; leveledUpCharge: boolean } {
  const prevCharge = st.ballChargeLevel;
  st.comboCount = Math.min(12, st.comboCount + 1);
  st.comboTimer = 4.6;
  st.totalTrickPoints += points * st.comboCount;
  st.ballChargeLevel = Math.min(3, st.ballChargeLevel + chargeGain);
  return {
    rank: getStyleRank(st.comboCount),
    leveledUpCharge: st.ballChargeLevel > prevCharge,
  };
}

export function resetCombo(st: ComboAndChargeState): void {
  st.comboCount = 0;
  st.comboTimer = 0;
  st.ballChargeLevel = 0;
}

export function triggerMicroSlowMo(st: ComboAndChargeState, duration = 0.28, scale = 0.28): void {
  st.slowMoTimer = Math.max(st.slowMoTimer, duration);
  st.timeScale = scale;
}

export function updateComboTimers(st: ComboAndChargeState, rawDt: number): number {
  if (st.slowMoTimer > 0) {
    st.slowMoTimer -= rawDt;
    if (st.slowMoTimer <= 0) {
      st.timeScale = 1;
    }
  } else {
    st.timeScale = 1;
  }

  const dt = rawDt * st.timeScale;
  if (st.comboTimer > 0) {
    st.comboTimer -= dt;
    if (st.comboTimer <= 0) {
      st.comboCount = 0;
      st.ballChargeLevel = Math.max(0, st.ballChargeLevel - 1);
      if (st.ballChargeLevel > 0) st.comboTimer = 2.5;
    }
  }
  return dt;
}

// ============================================================================
// ANIME CINEMATIC CUT-IN BANNER (Captain Tsubasa RONC + Inazuma Eleven style!)
// ============================================================================
let cutInTimeout: number | null = null;

export function showAnimeCutIn(opts: {
  playerName: string;
  techName: string;
  element: ElementId;
  badgeText: string;
  isEnemy?: boolean;
  durationMs?: number;
}): void {
  const root = document.getElementById('anime-cutin');
  const badgeEl = document.getElementById('cutin-badge');
  const playerEl = document.getElementById('cutin-player');
  const techEl = document.getElementById('cutin-tech');
  const iconEl = document.getElementById('cutin-icon');
  const stripEl = document.getElementById('cutin-strip');
  if (!root || !badgeEl || !playerEl || !techEl || !iconEl || !stripEl) return;

  const meta = ELEMENTS[opts.element];
  badgeEl.textContent = opts.badgeText;
  playerEl.textContent = opts.playerName.toUpperCase();
  techEl.textContent = opts.techName.toUpperCase();
  iconEl.textContent = meta.icon;

  stripEl.style.borderColor = opts.isEnemy ? '#ff5555' : meta.cssColor;

  root.classList.remove('hidden');
  root.classList.remove('cutin-anim');
  // Force reflow so consecutive cut-ins replay crisp animation
  void root.offsetWidth;
  root.classList.add('cutin-anim');

  if (cutInTimeout) window.clearTimeout(cutInTimeout);
  cutInTimeout = window.setTimeout(() => {
    root.classList.add('hidden');
  }, opts.durationMs ?? 920);
}

// ============================================================================
// MARIO STRIKERS CHARGED MULTI-BALL MEGA-STRIKE PROJECTILES
// ============================================================================
export interface MegaSplitBall {
  team: 'home' | 'away';
  element: ElementId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  curve: number;
  delay: number;
  color: number;
  keeperDamage: number;
  root: PIXI.Container;
  shadow: PIXI.Graphics;
}

export class MegaStrikeManager {
  public balls: MegaSplitBall[] = [];

  public clear(): void {
    for (const b of this.balls) {
      if (b.root.parent) b.root.parent.removeChild(b.root);
      if (b.shadow.parent) b.shadow.parent.removeChild(b.shadow);
    }
    this.balls = [];
  }

  public launchSplitBarrage(opts: {
    team: 'home' | 'away';
    element: ElementId;
    originX: number;
    originY: number;
    count: number;
    baseSpeed: number;
    keeperDamage: number;
    curve: number;
    entityLayer: PIXI.Container;
    shadowLayer: PIXI.Container;
  }): void {
    const targetGoalX = opts.team === 'home' ? HALF_W + 18 : -HALF_W - 18;
    const color = ELEMENTS[opts.element].color;

    for (let i = 0; i < opts.count; i++) {
      // Spread target Y evenly across the goal mouth!
      const spreadT = opts.count === 1 ? 0 : (i / (opts.count - 1)) * 2 - 1;
      const targetY = spreadT * (GOAL_H * 0.36) + (Math.random() - 0.5) * 18;
      const dx = targetGoalX - opts.originX;
      const dy = targetY - opts.originY;
      const dist = Math.hypot(dx, dy) || 1;
      const spd = opts.baseSpeed * (0.96 + i * 0.05);

      const shadow = new PIXI.Graphics();
      shadow.beginFill(P.ink, 0.36);
      shadow.drawEllipse(0, 0, 11, 5.5);
      shadow.endFill();
      shadow.visible = false;
      opts.shadowLayer.addChild(shadow);

      const root = new PIXI.Container();
      root.visible = false;

      const aura = new PIXI.Graphics();
      aura.beginFill(color, 0.65);
      aura.drawCircle(0, 0, 20);
      aura.beginFill(0xffffff, 0.78);
      aura.drawCircle(0, 0, 12);
      aura.endFill();
      aura.blendMode = PIXI.BLEND_MODES.ADD;
      root.addChild(aura);

      const core = new PIXI.Graphics();
      core.lineStyle(2.4, P.ink, 0.95);
      core.beginFill(0xfffbeb);
      core.drawCircle(0, 0, 10);
      core.endFill();
      root.addChild(core);

      opts.entityLayer.addChild(root);

      this.balls.push({
        team: opts.team,
        element: opts.element,
        x: opts.originX,
        y: opts.originY,
        z: 42 + i * 8,
        vx: (dx / dist) * spd,
        vy: (dy / dist) * spd,
        vz: 75 + i * 15,
        curve: opts.curve * (i % 2 === 0 ? 1 : -1) * 0.55,
        delay: i * 0.13,
        color,
        keeperDamage: opts.keeperDamage,
        root,
        shadow,
      });
    }
  }

  public update(
    dt: number,
    keeper: {
      x: number;
      y: number;
      spirit: number;
      element: ElementId;
      onSave: (bx: number, by: number, drain: number, broken: boolean) => void;
    } | null,
    callbacks: {
      onTrail: (x: number, y: number, z: number, element: ElementId) => void;
      onSplitGoal: (team: 'home' | 'away', x: number, y: number, color: number) => void;
      onWallHit: (x: number, y: number, color: number) => void;
    },
  ): void {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i]!;
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }

      b.root.visible = true;
      b.shadow.visible = true;

      b.vy += b.curve * dt;
      b.vz -= 380 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z = Math.max(4, b.z + b.vz * dt);

      b.root.position.set(b.x, b.y - b.z);
      b.root.zIndex = b.y + 8;
      b.shadow.position.set(b.x, b.y + 8);

      if (Math.random() < 0.7) {
        callbacks.onTrail(b.x, b.y, b.z, b.element);
      }

      // Check Goalkeeper intercept!
      if (keeper && Math.hypot(keeper.x - b.x, keeper.y - b.y) < 56 && b.z < 98) {
        // If keeper still has Spirit >= 18, they can block this split-ball at a heavy Spirit cost!
        if (keeper.spirit >= 22 && Math.random() < 0.62) {
          keeper.onSave(b.x, b.y, b.keeperDamage, false);
          this.removeBall(i);
          continue;
        } else if (keeper.spirit > 0) {
          keeper.onSave(b.x, b.y, b.keeperDamage, true);
          // Guard broken! Ball blasts right through into the goal!
        }
      }

      // Side wall bounce
      if (b.y < -HALF_H + 12 || b.y > HALF_H - 12) {
        b.vy *= -0.85;
        b.y = Math.max(-HALF_H + 12, Math.min(HALF_H - 12, b.y));
      }

      const inMouth = Math.abs(b.y) < GOAL_H / 2 - 4;
      if (b.team === 'home' && b.x >= HALF_W) {
        if (inMouth) {
          callbacks.onSplitGoal('home', b.x, b.y, b.color);
        } else {
          callbacks.onWallHit(HALF_W - 8, b.y, b.color);
        }
        this.removeBall(i);
      } else if (b.team === 'away' && b.x <= -HALF_W) {
        if (inMouth) {
          callbacks.onSplitGoal('away', b.x, b.y, b.color);
        } else {
          callbacks.onWallHit(-HALF_W + 8, b.y, b.color);
        }
        this.removeBall(i);
      }
    }
  }

  private removeBall(idx: number): void {
    const b = this.balls[idx];
    if (!b) return;
    if (b.root.parent) b.root.parent.removeChild(b.root);
    if (b.shadow.parent) b.shadow.parent.removeChild(b.shadow);
    this.balls.splice(idx, 1);
  }
}
