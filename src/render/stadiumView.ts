import * as PIXI from 'pixi.js';
import {
  getBakedArenaPiece,
  getBakedFruitTexture,
  getKitchenPropTexture,
  KITCHEN_PROP_NAMES,
  type KitchenBiomeId,
  type KitchenPropName,
} from './kitchenAssets';
import { fillRoughGrass, paintChalk, paintTurf, TURF_RES } from './grass';
import { hash, hexCss, P, rgbaCss, shade, stream } from './palette';

export type MapThemeId = 'clasica' | 'selva' | 'despensa' | 'cyberpunk';

export const FIELD_W = 1160;
export const FIELD_H = 660;
export const HALF_W = FIELD_W / 2;
export const HALF_H = FIELD_H / 2;
export const GOAL_H = 210;
export const GOAL_D = 66;
/** Drawn crossbar height (goals count below z = 114, measured at the ball's centre) and roof depth. */
const GOAL_Z = 106;
const ROOF_D = 24;

export interface MapMeta {
  id: MapThemeId;
  badge: string;
  shortBtn: string;
  label: string;
  bgColor: number;
  dustColors: number[];
  wallSparkColor: number;
}

export const MAP_THEMES: Record<MapThemeId, MapMeta> = {
  clasica: {
    id: 'clasica',
    badge: 'COCINA',
    shortBtn: '🍳 Cocina',
    label: '🍳 Cocina Clásica (Kitchen-War)',
    bgColor: 0x361b3d,
    dustColors: [P.creamLight, P.cream, P.orangeLight],
    wallSparkColor: P.orangeLight,
  },
  selva: {
    id: 'selva',
    badge: 'SELVA',
    shortBtn: '🌴 Selva',
    label: '🌴 Selva Frutal (Kitchen-War)',
    bgColor: 0x243b2c,
    dustColors: [P.greenLight, P.green, P.cream],
    wallSparkColor: P.greenLight,
  },
  despensa: {
    id: 'despensa',
    badge: 'HELADA',
    shortBtn: '❄️ Helada',
    label: '❄️ Cámara Fría (Kitchen-War)',
    bgColor: 0x1e354d,
    dustColors: [0xffffff, 0xbfeaff, 0x7dd3fc],
    wallSparkColor: 0x7dd3fc,
  },
  cyberpunk: {
    id: 'cyberpunk',
    badge: 'CYBER',
    shortBtn: '🌃 Cyber',
    label: '🌃 Cyber Cocina Neo-Office',
    bgColor: 0x050712,
    dustColors: [0x00f0ff, 0xfacc15, 0xff2a85],
    wallSparkColor: 0x00f0ff,
  },
};

export interface WeatherParticle {
  g: PIXI.Graphics;
  vx: number;
  vy: number;
  swayPhase: number;
  swayAmp: number;
  spin: number;
}

export interface HoverDrone {
  g: PIXI.Graphics;
  angle: number;
  rx: number;
  ry: number;
  speed: number;
}

export interface GoalNetState {
  leftBulge: number;
  leftVel: number;
  leftHitY: number;
  rightBulge: number;
  rightVel: number;
  rightHitY: number;
  netGraphics: PIXI.Graphics | null;
  topOverlayGraphics: PIXI.Graphics | null;
}

/** Draws an octagonal kitchen-war placemat on a 2D canvas (matching `baseMat` in `arenaView.ts`). */
function drawOctagonPlacemat(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  colorHex: number,
): void {
  const poly = (r: number) => {
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  ctx.fillStyle = rgbaCss(P.ink, 0.16);
  poly(radius * 1.07);
  ctx.fill();

  ctx.fillStyle = hexCss(shade(colorHex, 0.75));
  ctx.strokeStyle = rgbaCss(P.ink, 0.55);
  ctx.lineWidth = 4;
  poly(radius);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = rgbaCss(colorHex, 0.78);
  ctx.strokeStyle = rgbaCss(P.creamLight, 0.85);
  ctx.lineWidth = 2.5;
  poly(radius * 0.86);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = rgbaCss(P.creamLight, 0.62);
  poly(radius * 0.56);
  ctx.fill();

  ctx.fillStyle = rgbaCss(colorHex, 0.9);
  poly(radius * 0.32);
  ctx.fill();

  ctx.fillStyle = hexCss(P.creamLight);
  poly(radius * 0.13);
  ctx.fill();
}

/** Draws a warm honey/juice puddle from `kitchen-war` (`drawPuddle` in `arenaView.ts`). */
function drawHoneyPuddle(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, tint: number): void {
  ctx.save();
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const wob = 1 + 0.16 * Math.sin(a * 2 + 0.7) + 0.1 * Math.cos(a * 3);
    const px = cx + Math.cos(a) * rx * wob;
    const py = cy + Math.sin(a) * ry * wob;
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = rgbaCss(tint, 0.38);
  ctx.fill();
  ctx.strokeStyle = rgbaCss(shade(tint, 0.72), 0.45);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx - rx * 0.25, cy - ry * 0.22, rx * 0.28, ry * 0.18, -0.3, 0, Math.PI * 2);
  ctx.fillStyle = rgbaCss(P.creamLight, 0.55);
  ctx.fill();
  ctx.restore();
}

/** Builds the low-poly floating sky clouds & crumbs backdrop from `kitchen-war` (`buildSky`). */
export function buildKitchenSkyBackdrop(theme: MapThemeId): PIXI.Graphics {
  const g = new PIXI.Graphics();
  // Selva sits in a real forest clearing (see surroundings.ts), not on a floating island.
  if (theme === 'cyberpunk' || theme === 'selva') return g;

  const rnd = stream(theme === 'despensa' ? 79 : 21);
  const blob = (cx: number, cy: number, rx: number, ry: number, sides: number, col: number, alpha: number) => {
    const pts: number[] = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + 0.28;
      pts.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
    }
    g.beginFill(col, alpha);
    g.drawPolygon(pts);
    g.endFill();
  };

  const cloudShadow = theme === 'despensa' ? 0x6b9ac4 : P.purpleLight;
  const cloudPuff = theme === 'despensa' ? 0xf0faff : P.creamLight;

  for (let n = 0; n < 22; n++) {
    const angle = (n / 22) * Math.PI * 2 + rnd() * 0.25;
    const distX = 760 + rnd() * 340;
    const distY = 470 + rnd() * 240;
    const cx = Math.cos(angle) * distX;
    const cy = Math.sin(angle) * distY;
    const size = 65 + rnd() * 85;

    blob(cx, cy + size * 0.16, size * 1.25, size * 0.32, 7, cloudShadow, 0.24);
    blob(cx - size * 0.12, cy + size * 0.05, size * 0.85, size * 0.22, 7, P.tealLight, 0.15);
    for (let k = 0; k < 3; k++) {
      blob(
        cx + (k - 1) * size * 0.54,
        cy - rnd() * size * 0.16,
        size * (0.44 + rnd() * 0.2),
        size * (0.22 + rnd() * 0.12),
        6,
        cloudPuff,
        0.34,
      );
    }
  }

  // Floating low-poly island crumbs around the countertop/island
  const rockCol = theme === 'despensa' ? 0x7ba7cc : P.purpleDark;
  const topCol = theme === 'despensa' ? 0xd6effa : P.creamDark;
  for (let n = 0; n < 14; n++) {
    const a = (n / 14) * Math.PI * 2 + 0.18;
    const cx = Math.cos(a) * (720 + rnd() * 220);
    const cy = Math.sin(a) * (445 + rnd() * 160);
    const size = 30 + rnd() * 44;
    const tipX = cx + (rnd() - 0.5) * size * 0.45;
    const tipY = cy + size * (1.0 + rnd() * 0.7);

    g.beginFill(shade(rockCol, 0.9), 0.9);
    g.drawPolygon([cx - size, cy, cx, cy + size * 0.34, tipX, tipY]);
    g.endFill();

    g.beginFill(shade(rockCol, 0.62), 0.9);
    g.drawPolygon([cx, cy + size * 0.34, cx + size, cy, tipX, tipY]);
    g.endFill();

    blob(cx, cy, size, size * 0.38, 6, topCol, 0.95);
    blob(cx - size * 0.16, cy - size * 0.06, size * 0.42, size * 0.14, 6, P.creamLight, 0.35);
  }

  return g;
}

/**
 * High-resolution tactile pitch & floating diorama island canvas texture using
 * the exact floor recipes from `kitchen-war/apps/game/src/render/arenaView.ts`!
 */
export function buildPitchTexture(theme: MapThemeId): PIXI.Texture {
  const pad = 175;
  const c = document.createElement('canvas');
  const res = theme === 'selva' ? TURF_RES : 1;
  c.width = (FIELD_W + pad * 2) * res;
  c.height = (FIELD_H + pad * 2) * res;
  const ctx = c.getContext('2d')!;
  ctx.scale(res, res);

  const ox = pad;
  const oy = pad;

  if (theme === 'cyberpunk') {
    ctx.fillStyle = '#050712';
    ctx.fillRect(0, 0, c.width, c.height);

    const grad = ctx.createLinearGradient(ox, oy, ox + FIELD_W, oy + FIELD_H);
    grad.addColorStop(0, '#071329');
    grad.addColorStop(0.5, '#0b0e20');
    grad.addColorStop(1, '#1a0826');
    ctx.fillStyle = grad;
    ctx.fillRect(ox, oy, FIELD_W, FIELD_H);

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.07)';
    ctx.lineWidth = 1;
    for (let x = ox; x <= ox + FIELD_W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + FIELD_H);
      ctx.stroke();
    }
    for (let y = oy; y <= oy + FIELD_H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + FIELD_W, y);
      ctx.stroke();
    }

    const drawCircuits = (isRight: boolean) => {
      ctx.strokeStyle = isRight ? 'rgba(255, 42, 133, 0.35)' : 'rgba(0, 240, 255, 0.35)';
      ctx.fillStyle = isRight ? '#ff2a85' : '#00f0ff';
      ctx.lineWidth = 3;
      const xBase = isRight ? ox + FIELD_W * 0.54 : ox + 40;
      for (let i = 0; i < 12; i++) {
        const x1 = xBase + ((i * 83) % (FIELD_W * 0.38));
        const y1 = oy + 45 + ((i * 107) % (FIELD_H - 90));
        const x2 = x1 + (isRight ? -55 : 55);
        const y2 = y1 + (i % 2 === 0 ? 36 : -36);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y1);
        ctx.lineTo(x2 + (isRight ? -24 : 24), y2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x1, y1, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    drawCircuits(false);
    drawCircuits(true);

    const bGrad = ctx.createLinearGradient(ox, oy, ox + FIELD_W, oy);
    bGrad.addColorStop(0, '#00f0ff');
    bGrad.addColorStop(0.5, '#8b5cf6');
    bGrad.addColorStop(1, '#ff2a85');
    ctx.strokeStyle = bGrad;
    ctx.lineWidth = 7;
    ctx.shadowBlur = 18;
    ctx.shadowColor = '#00f0ff';
    ctx.strokeRect(ox, oy, FIELD_W, FIELD_H);

    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ox + FIELD_W / 2, oy);
    ctx.lineTo(ox + FIELD_W / 2, oy + FIELD_H);
    ctx.stroke();

    ctx.lineWidth = 6;
    ctx.strokeStyle = '#00f0ff';
    ctx.beginPath();
    ctx.arc(ox + FIELD_W / 2, oy + FIELD_H / 2, 92, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    ctx.strokeStyle = '#ff2a85';
    ctx.beginPath();
    ctx.arc(ox + FIELD_W / 2, oy + FIELD_H / 2, 92, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ox + FIELD_W / 2, oy + FIELD_H / 2, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = '#00f0ff';
    ctx.strokeRect(ox, oy + FIELD_H / 2 - 165, 165, 330);
    ctx.strokeStyle = '#ff2a85';
    ctx.strokeRect(ox + FIELD_W - 165, oy + FIELD_H / 2 - 165, 165, 330);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#070c1e';
    ctx.fillRect(ox, oy - 40, FIELD_W, 26);
    ctx.fillStyle = '#00f0ff';
    ctx.fillRect(ox, oy - 40, FIELD_W, 3);
    ctx.fillStyle = '#ff2a85';
    ctx.fillRect(ox, oy - 17, FIELD_W, 3);
    ctx.font = '900 14px "Lilita One", system-ui, sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'center';
    ctx.fillText('CYBER COCINA STRIKERS   ///   FRUTANKE × STRIKER OFFICE   ///   NEO-ARCADE', ox + FIELD_W / 2, oy - 22);

    return PIXI.Texture.from(c);
  }

  // =========================================================================
  // KITCHEN-WAR TACTILE DIORAMA ISLANDS: CLASICA | SELVA | DESPENSA
  // =========================================================================
  const margin = 82;
  const boardX = ox - margin;
  const boardY = oy - margin;
  const boardW = FIELD_W + margin * 2;
  const boardH = FIELD_H + margin * 2;
  const slabDepth = 30;
  const cornerR = 26;

  const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };

  if (theme === 'selva') {
    fillRoughGrass(ctx);
  } else {
    // 1. Floating Diorama Drop Shadow + 3D Countertop Slab Thickness!
    ctx.fillStyle = rgbaCss(P.ink, 0.38);
    roundRect(boardX + 6, boardY + slabDepth + 14, boardW, boardH, cornerR + 4);
    ctx.fill();

    const slabColor =
      theme === 'clasica' ? P.brown : 0x3a5678;
    const slabDark = shade(slabColor, 0.72);

    // Extruded front lip of the butcher-block / island
    ctx.fillStyle = hexCss(slabDark);
    roundRect(boardX, boardY + slabDepth, boardW, boardH, cornerR);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = hexCss(P.ink);
    ctx.stroke();

    // Outer Stadium Apron Top Surface
    const apronFill =
      theme === 'clasica' ? P.creamDark : 0x9ec9e6;
    ctx.fillStyle = hexCss(apronFill);
    roundRect(boardX, boardY, boardW, boardH, cornerR);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = hexCss(P.ink);
    ctx.stroke();

    // Double diorama inset bevel rim (exact `arenaView.ts` detail!)
    ctx.lineWidth = 3;
    ctx.strokeStyle = rgbaCss(P.creamLight, 0.55);
    roundRect(boardX + 8, boardY + 8, boardW - 16, boardH - 16, cornerR - 4);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = rgbaCss(P.ink, 0.28);
    roundRect(boardX + 15, boardY + 15, boardW - 30, boardH - 30, cornerR - 8);
    ctx.stroke();

    // Four hex corner fasteners on the butcher-block / vault board!
    const boltOffsets = [
      [boardX + 28, boardY + 28],
      [boardX + boardW - 28, boardY + 28],
      [boardX + 28, boardY + boardH - 28],
      [boardX + boardW - 28, boardY + boardH - 28],
    ];
    for (const [bx, by] of boltOffsets) {
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.5;
        const px = bx! + Math.cos(a) * 9;
        const py = by! + Math.sin(a) * 9;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = hexCss(theme === 'despensa' ? 0x427c80 : P.purpleDark);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = hexCss(P.ink);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx! - 2, by! - 2, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = rgbaCss(P.creamLight, 0.65);
      ctx.fill();
    }

  }

  // 2. Playable 5v5 Pitch Tiles (`20 x 12` tactile tiles across `1160 x 660`)
  const cols = 20;
  const rows = 12;
  const tw = FIELD_W / cols;
  const th = FIELD_H / rows;

  const tileLight = theme === 'clasica' ? P.creamLight : 0xd6effa;
  const tileDark = theme === 'clasica' ? P.cream : 0xc4e5f5;

  if (theme === 'selva') paintTurf(ctx, ox, oy, FIELD_W, FIELD_H);
  else for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const tx = ox + i * tw;
      const ty = oy + j * th;
      const checker = (i + j) % 2 === 0;
      const base = checker ? tileLight : tileDark;

      const v = 0.97 + hash(i, j, 1) * 0.06;
      ctx.fillStyle = hexCss(shade(base, v));
      ctx.fillRect(tx, ty, tw + 0.6, th + 0.6);

      // Per-biome surface grain
      if (theme === 'clasica') {
        // Subtle butcher-block wood grain lines + tile bevel seam
        ctx.strokeStyle = rgbaCss(P.brown, 0.11);
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);

        ctx.strokeStyle = rgbaCss(P.brown, 0.09);
        for (let g = 1; g <= 3; g++) {
          const gy = ty + (th * g) / 4 + (hash(i, j, g + 10) - 0.5) * 4;
          ctx.beginPath();
          ctx.moveTo(tx + 4, gy);
          ctx.lineTo(tx + tw - 4, gy);
          ctx.stroke();
        }
      } else if (theme === 'despensa') {
        // Frosted tile seam
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
      }
    }
  }

  // 3. Biome Signature Surface Details (from `kitchen-war/apps/game/src/render/arenaView.ts`!)
  const rnd = stream(theme === 'clasica' ? 101 : theme === 'selva' ? 202 : 303);

  if (theme === 'clasica') {
    // Deliberate butcher-block knife-cut scratches!
    for (let k = 0; k < 26; k++) {
      const kx = ox + 50 + rnd() * (FIELD_W - 100);
      const ky = oy + 40 + rnd() * (FIELD_H - 80);
      const len = 18 + rnd() * 26;
      const ang = (rnd() - 0.5) * 0.9;
      ctx.strokeStyle = rgbaCss(P.brown, 0.32);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.lineTo(kx + Math.cos(ang) * len, ky + Math.sin(ang) * len);
      ctx.stroke();

      ctx.strokeStyle = rgbaCss(P.creamLight, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(kx, ky + 1.5);
      ctx.lineTo(kx + Math.cos(ang) * len, ky + Math.sin(ang) * len + 1.5);
      ctx.stroke();
    }

    // Honey / orange-syrup spills along the outer apron sidelines!
    drawHoneyPuddle(ctx, ox + 170, oy - 38, 34, 15, P.orange);
    drawHoneyPuddle(ctx, ox + FIELD_W - 190, oy + FIELD_H + 38, 38, 16, P.redLight);
    drawHoneyPuddle(ctx, ox + 420, oy + FIELD_H + 40, 28, 13, P.orangeLight);
  } else if (theme === 'selva') {
    // Scattered fallen tropical leaves & pebbles
    for (let k = 0; k < 22; k++) {
      const lx = ox + 20 + rnd() * (FIELD_W - 40);
      const ly = oy + 20 + rnd() * (FIELD_H - 40);
      const ang = rnd() * Math.PI * 2;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = k % 3 === 0 ? rgbaCss(P.orangeLight, 0.55) : rgbaCss(0x4d7c3f, 0.5);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (theme === 'despensa') {
    // Diagonal specular ice sheen bands across the frozen floor!
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, FIELD_W, FIELD_H);
    ctx.clip();
    for (let k = -2; k < 7; k++) {
      const bx = ox + k * 230;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.beginPath();
      ctx.moveTo(bx, oy);
      ctx.lineTo(bx + 68, oy);
      ctx.lineTo(bx - 160, oy + FIELD_H);
      ctx.lineTo(bx - 228, oy + FIELD_H);
      ctx.closePath();
      ctx.fill();
    }
    // Crystalline ice fissures
    ctx.strokeStyle = 'rgba(107, 154, 196, 0.42)';
    ctx.lineWidth = 1.8;
    for (let k = 0; k < 14; k++) {
      let cx = ox + 80 + rnd() * (FIELD_W - 160);
      let cy = oy + 60 + rnd() * (FIELD_H - 120);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let seg = 0; seg < 4; seg++) {
        cx += (rnd() - 0.5) * 38;
        cy += (rnd() - 0.5) * 28;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Kitchen-War Octagonal Team Base Placemats (`P.teal` Home vs `P.red` Away + Center Spot!)
  // (Selva is a real grass pitch, so it gets chalk spots with its lines instead.)
  if (theme !== 'selva') {
    drawOctagonPlacemat(ctx, ox + FIELD_W / 2, oy + FIELD_H / 2, 46, P.purple);
    drawOctagonPlacemat(ctx, ox + 115, oy + FIELD_H / 2, 34, P.teal);
    drawOctagonPlacemat(ctx, ox + FIELD_W - 115, oy + FIELD_H / 2, 34, P.red);
  }

  // 5. Tactile Soccer Pitch Chalk / Painted Lines with Kitchen-War Ink Outline!
  const lineMain = theme === 'clasica' ? '#fff9ed' : '#ffffff';
  const lineShadow = theme === 'clasica' ? rgbaCss(P.brown, 0.48) : 'rgba(58, 86, 120, 0.45)';

  const drawPitchLines = (ctx: CanvasRenderingContext2D, strokeStyle: string, width: number) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';

    // Outer touchline
    ctx.strokeRect(ox, oy, FIELD_W, FIELD_H);

    // Halfway line & center circle
    ctx.beginPath();
    ctx.moveTo(ox + FIELD_W / 2, oy);
    ctx.lineTo(ox + FIELD_W / 2, oy + FIELD_H);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ox + FIELD_W / 2, oy + FIELD_H / 2, 92, 0, Math.PI * 2);
    ctx.stroke();

    // Penalty boxes & 6-yard boxes
    ctx.strokeRect(ox, oy + FIELD_H / 2 - 165, 165, 330);
    ctx.strokeRect(ox, oy + FIELD_H / 2 - 84, 60, 168);
    ctx.strokeRect(ox + FIELD_W - 165, oy + FIELD_H / 2 - 165, 165, 330);
    ctx.strokeRect(ox + FIELD_W - 60, oy + FIELD_H / 2 - 84, 60, 168);

    // Penalty arcs
    ctx.beginPath();
    ctx.arc(ox + 125, oy + FIELD_H / 2, 64, -0.82, 0.82);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ox + FIELD_W - 125, oy + FIELD_H / 2, 64, Math.PI - 0.82, Math.PI + 0.82);
    ctx.stroke();

    // Corner arcs
    const ca = 24;
    ctx.beginPath(); ctx.arc(ox, oy, ca, 0, Math.PI / 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(ox + FIELD_W, oy, ca, Math.PI / 2, Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(ox + FIELD_W, oy + FIELD_H, ca, Math.PI, Math.PI * 1.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(ox, oy + FIELD_H, ca, -Math.PI / 2, 0); ctx.stroke();
  };

  if (theme === 'selva') {
    paintChalk(ctx, (layer) => {
      drawPitchLines(layer, '#f7f8ee', 6.5);
      layer.fillStyle = '#f7f8ee';
      for (const sx of [ox + 115, ox + FIELD_W / 2, ox + FIELD_W - 115]) {
        layer.beginPath();
        layer.arc(sx, oy + FIELD_H / 2, 7, 0, Math.PI * 2);
        layer.fill();
      }
    });
  } else {
    drawPitchLines(ctx, lineShadow, 11);
    drawPitchLines(ctx, lineMain, 6);
  }

  // North Tactile Kitchen-War Stadium Banner Strip
  const bannerY = oy - 54;
  ctx.fillStyle = hexCss(P.ink);
  roundRect(ox + 70, bannerY, FIELD_W - 140, 32, 10);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = hexCss(theme === 'despensa' ? P.tealLight : P.orangeLight);
  ctx.stroke();

  ctx.font = '900 15px "Lilita One", system-ui, sans-serif';
  ctx.fillStyle = hexCss(P.creamLight);
  ctx.textAlign = 'center';
  const bannerTitle =
    theme === 'clasica'
      ? '🍳 COCINA CLÁSICA   ★   TEXTURAS FRUTANKE   ★   LIGA DEL ALMUERZO   ★   DEV STRIKERS'
      : theme === 'selva'
        ? '🌴 SELVA FRUTAL   ★   ARENA TROPICAL FRUTANKE   ★   SUPER OVERDRIVES   ★   DEV STRIKERS'
        : '❄️ CÁMARA FRÍA   ★   DESPENSA POLAR FRUTANKE   ★   TIRO EN LLAMAS   ★   DEV STRIKERS';
  ctx.fillText(bannerTitle, ox + FIELD_W / 2, bannerY + 21);

  // Mipmaps keep the fine blades from shimmering while the camera pans.
  return PIXI.Texture.from(c, { resolution: res, mipmap: PIXI.MIPMAP_MODES.ON });
}

/**
 * Populates the outer stadium apron with actual 3D baked `kitchen-war` GLB landmarks
 * (`arbol-1`, `arbol-2`, `bloque-1..3`, `cobertura-1..2`, `bandera-azul`, `bandera-rojo`)
 * AND real `kitchen-war` PNG kitchenware & 3D fruits!
 * All props sit safely outside the playable `1160 x 660` pitch and depth-sort by `y`!
 */
export function populateKitchenApronProps(
  theme: MapThemeId,
  apronDecorLayer: PIXI.Container,
  entityLayer: PIXI.Container,
): PIXI.DisplayObject[] {
  const spawned: PIXI.DisplayObject[] = [];
  if (theme === 'cyberpunk') return spawned;

  const biome = theme as KitchenBiomeId;
  const rnd = stream(theme === 'clasica' ? 511 : theme === 'selva' ? 613 : 719);

  const addPropSprite = (
    tex: PIXI.Texture | null,
    x: number,
    y: number,
    targetSize: number,
    inEntityLayer = true,
  ) => {
    if (!tex) return;
    const shadow = new PIXI.Graphics();
    shadow.beginFill(P.ink, 0.24);
    shadow.drawEllipse(x, y + 6, targetSize * 0.34, targetSize * 0.15);
    shadow.endFill();
    apronDecorLayer.addChild(shadow);
    spawned.push(shadow);

    const sp = new PIXI.Sprite(tex);
    sp.anchor.set(0.5, 0.82);
    const maxDim = Math.max(tex.width || 64, tex.height || 64);
    sp.scale.set(targetSize / maxDim);
    sp.position.set(x, y + 8);
    sp.zIndex = y;

    if (inEntityLayer) {
      entityLayer.addChild(sp);
    } else {
      apronDecorLayer.addChild(sp);
    }
    spawned.push(sp);
  };

  // 1. Four 3D Kitchen-War Team Corner Totems / Flags (`bandera-azul` left, `bandera-rojo` right)
  const blueFlag = getBakedArenaPiece(biome, 'bandera-azul');
  const redFlag = getBakedArenaPiece(biome, 'bandera-rojo');
  addPropSprite(blueFlag, -HALF_W - 14, -HALF_H - 6, 86, true);
  addPropSprite(blueFlag, -HALF_W - 14, HALF_H + 10, 86, true);
  addPropSprite(redFlag, HALF_W + 14, -HALF_H - 6, 86, true);
  addPropSprite(redFlag, HALF_W + 14, HALF_H + 10, 86, true);

  // Selva's trees come from surroundings.ts.
  if (theme === 'selva') return spawned;

  // 2. Perimeter 3D Landmarks & Real Kitchen-War Props along North & South Apron!
  const fruitKeys = ['pina', 'sandia', 'banana', 'naranja', 'limon', 'coco', 'cereza', 'granada'];
  const xSpots = [-510, -390, -270, -150, 150, 270, 390, 510];

  for (let idx = 0; idx < xSpots.length; idx++) {
    const x = xSpots[idx]! + (rnd() - 0.5) * 24;
    const northY = -HALF_H - 34 - rnd() * 16;
    const southY = HALF_H + 46 + rnd() * 14;

    if (theme === 'despensa') {
      // Ice Spires & Waffle Towers (Cámara Fría) + 3D Fruits!
      const treeNorth = getBakedArenaPiece(biome, idx % 2 === 0 ? 'arbol-1' : 'arbol-2');
      const treeSouth = getBakedArenaPiece(biome, idx % 2 === 1 ? 'arbol-1' : 'arbol-2');
      if (idx % 2 === 0) {
        addPropSprite(treeNorth, x, northY, 118, true);
      } else {
        const fruitTex = getBakedFruitTexture(fruitKeys[idx % fruitKeys.length]!);
        addPropSprite(fruitTex, x, northY + 6, 58, true);
      }

      if (idx % 2 === 1) {
        addPropSprite(treeSouth, x, southY, 122, true);
      } else {
        const blk = getBakedArenaPiece(biome, idx % 4 === 0 ? 'cobertura-1' : 'bloque-1');
        addPropSprite(blk, x, southY - 4, 76, true);
      }
    } else {
      // Cocina Clásica: 3D kitchen counter blocks + real PNG kitchenware (`pot-stew`, `frying-pan`, `cheese`, etc.) + 3D fruits!
      const northPropName: KitchenPropName = KITCHEN_PROP_NAMES[(idx * 3) % KITCHEN_PROP_NAMES.length]!;
      const southPropName: KitchenPropName = KITCHEN_PROP_NAMES[(idx * 5 + 2) % KITCHEN_PROP_NAMES.length]!;

      if (idx % 3 === 0) {
        const counterTex = getBakedArenaPiece('clasica', idx % 2 === 0 ? 'cobertura-1' : 'bloque-2');
        addPropSprite(counterTex, x, northY + 2, 74, true);
      } else {
        addPropSprite(getKitchenPropTexture(northPropName, 'iso'), x, northY + 6, 54, true);
      }

      if (idx % 3 === 1) {
        const fruitTex = getBakedFruitTexture(fruitKeys[idx % fruitKeys.length]!);
        addPropSprite(fruitTex, x, southY - 4, 56, true);
      } else {
        addPropSprite(getKitchenPropTexture(southPropName, 'iso'), x, southY - 2, 56, true);
      }
    }
  }

  // Side apron props behind/beside the goals (above & below goal mouths)
  const sideYSpots = [-235, 245];
  for (let i = 0; i < sideYSpots.length; i++) {
    const sy = sideYSpots[i]!;
    if (theme === 'clasica') {
      addPropSprite(getKitchenPropTexture(i === 0 ? 'pot-stew' : 'steamer', 'iso'), -HALF_W - 44, sy, 60, true);
      addPropSprite(getKitchenPropTexture(i === 0 ? 'knife-block' : 'watermelon', 'iso'), HALF_W + 44, sy, 60, true);
    } else {
      const piece = getBakedArenaPiece(biome, i === 0 ? 'arbol-1' : 'bloque-1');
      addPropSprite(piece, -HALF_W - 46, sy, 102, true);
      addPropSprite(piece, HALF_W + 46, sy, 102, true);
    }
  }

  return spawned;
}

/** Spawns biome-specific ambient floating weather particles (leaves in Selva, frost snow in Despensa, flour/spice motes in Cocina, rain in Cyber). */
export function buildBiomeWeather(
  theme: MapThemeId,
  weatherLayer: PIXI.Container,
): { particles: WeatherParticle[]; drones: HoverDrone[] } {
  const particles: WeatherParticle[] = [];
  const drones: HoverDrone[] = [];

  if (theme === 'cyberpunk') {
    for (let i = 0; i < 65; i++) {
      const g = new PIXI.Graphics();
      g.lineStyle(1.4, 0x7dd3fc, 0.32);
      g.moveTo(0, 0);
      g.lineTo(-4, 16);
      g.x = (Math.random() - 0.5) * (FIELD_W + 280);
      g.y = (Math.random() - 0.5) * (FIELD_H + 220);
      weatherLayer.addChild(g);
      particles.push({ g, vx: -110, vy: 470 + Math.random() * 210, swayPhase: 0, swayAmp: 0, spin: 0 });
    }
    for (let i = 0; i < 2; i++) {
      const dg = new PIXI.Graphics();
      const col = i === 0 ? 0x00f0ff : 0xff2a85;
      dg.lineStyle(2, col, 0.85);
      dg.beginFill(0x0f172a, 0.9);
      dg.drawCircle(0, 0, 12);
      dg.endFill();
      dg.beginFill(col, 0.25);
      dg.drawCircle(0, 0, 24);
      dg.endFill();
      weatherLayer.addChild(dg);
      drones.push({ g: dg, angle: i * Math.PI, rx: 460, ry: 280, speed: 0.45 + i * 0.15 });
    }
  } else if (theme === 'selva') {
    // Floating tropical leaves drifting across the canopy
    const leafColors = [P.greenLight, P.green, P.orangeLight];
    for (let i = 0; i < 24; i++) {
      const g = new PIXI.Graphics();
      const col = leafColors[i % leafColors.length]!;
      g.lineStyle(1.2, P.ink, 0.45);
      g.beginFill(col, 0.82);
      g.drawEllipse(0, 0, 6.5, 3.2);
      g.endFill();
      g.x = (Math.random() - 0.5) * (FIELD_W + 260);
      g.y = (Math.random() - 0.5) * (FIELD_H + 200);
      g.rotation = Math.random() * Math.PI * 2;
      weatherLayer.addChild(g);
      particles.push({
        g,
        vx: 24 + Math.random() * 22,
        vy: 38 + Math.random() * 28,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 26 + Math.random() * 18,
        spin: (Math.random() - 0.5) * 2.4,
      });
    }
  } else if (theme === 'despensa') {
    // Crisp sparkling polar frost flakes
    for (let i = 0; i < 38; i++) {
      const g = new PIXI.Graphics();
      const r = 2 + Math.random() * 2.6;
      g.beginFill(0xffffff, 0.78);
      g.drawCircle(0, 0, r);
      g.endFill();
      g.x = (Math.random() - 0.5) * (FIELD_W + 260);
      g.y = (Math.random() - 0.5) * (FIELD_H + 200);
      weatherLayer.addChild(g);
      particles.push({
        g,
        vx: -18 - Math.random() * 20,
        vy: 52 + Math.random() * 42,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 18 + Math.random() * 14,
        spin: 0,
      });
    }
  } else {
    // Cocina Clásica: warm golden kitchen steam / flour sparkles floating gently
    for (let i = 0; i < 18; i++) {
      const g = new PIXI.Graphics();
      g.beginFill(i % 2 === 0 ? P.creamLight : P.orangeLight, 0.42);
      g.drawCircle(0, 0, 2.2 + Math.random() * 2.2);
      g.endFill();
      g.x = (Math.random() - 0.5) * (FIELD_W + 200);
      g.y = (Math.random() - 0.5) * (FIELD_H + 180);
      weatherLayer.addChild(g);
      particles.push({
        g,
        vx: 10 + Math.random() * 12,
        vy: -20 - Math.random() * 18,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 15,
        spin: 0,
      });
    }
  }

  return { particles, drones };
}

/**
 * Updates and renders the deformable 2.5D goal nets & tactile goalposts!
 * When the ball slams into a net, `leftBulge` or `rightBulge` springs outward and ripples!
 */
export function updateAndDrawGoalNets(
  dt: number,
  theme: MapThemeId,
  state: GoalNetState,
): void {
  const wasMoving = state.leftBulge || state.leftVel || state.rightBulge || state.rightVel;

  // Damped harmonic spring physics for realistic net ripple!
  const stiffness = 175;
  const damping = 9.5;

  state.leftVel += -stiffness * state.leftBulge * dt;
  state.leftVel *= Math.exp(-damping * dt);
  state.leftBulge += state.leftVel * dt;
  if (Math.abs(state.leftBulge) < 0.05 && Math.abs(state.leftVel) < 0.05) {
    state.leftBulge = 0;
    state.leftVel = 0;
  }

  state.rightVel += -stiffness * state.rightBulge * dt;
  state.rightVel *= Math.exp(-damping * dt);
  state.rightBulge += state.rightVel * dt;
  if (Math.abs(state.rightBulge) < 0.05 && Math.abs(state.rightVel) < 0.05) {
    state.rightBulge = 0;
    state.rightVel = 0;
  }

  const g = state.netGraphics;
  const topG = state.topOverlayGraphics;
  if (!g || !topG) return;
  // Nets at rest look the same every frame, so keep the geometry already built.
  if (!wasMoving && topG.geometry.graphicsData.length > 0) return;

  g.clear();
  topG.clear();

  const isCyber = theme === 'cyberpunk';
  const half = GOAL_H / 2;

  const drawSingleGoal = (isRight: boolean) => {
    const dir = isRight ? 1 : -1;
    const lineX = isRight ? HALF_W : -HALF_W;
    const bulge = isRight ? state.rightBulge : state.leftBulge;
    const hitY = isRight ? state.rightHitY : state.leftHitY;
    const teamCol = isCyber ? (isRight ? 0xff2a85 : 0x00f0ff) : isRight ? P.red : P.teal;
    const twineCol = isCyber ? teamCol : 0xffffff;

    type Pt = [number, number];
    // World (depth behind goal line, along-goal y, height) -> screen. Height lifts like the ball's
    // `y - z`, plus a slight outward lean so the mouth reads as an opening instead of a line.
    const at = (d: number, y: number, z: number): Pt => [lineX + dir * (d + z * 0.16), y - z];

    const path = (gr: PIXI.Graphics, pts: Pt[]) => {
      pts.forEach(([x, y], i) => (i ? gr.lineTo(x, y) : gr.moveTo(x, y)));
    };
    const stroke = (gr: PIXI.Graphics, pts: Pt[], width: number, color: number, alpha: number) => {
      gr.lineStyle({ width, color, alpha, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
      path(gr, pts);
    };
    /** Round metal tube: outline, shaded body, lit core and specular streak. */
    const tube = (gr: PIXI.Graphics, pts: Pt[], width: number, color: number) => {
      if (isCyber) stroke(gr, pts, width * 2.4, teamCol, 0.22);
      else stroke(gr, pts, width + 3, P.ink, 0.75);
      stroke(gr, pts, width, shade(color, 0.66), 1);
      const lit = pts.map(([x, y]): Pt => [x - width * 0.12, y - width * 0.12]);
      stroke(gr, lit, width * 0.62, color, 1);
      stroke(gr, lit.map(([x, y]): Pt => [x - width * 0.1, y - width * 0.1]), width * 0.2, 0xffffff, 0.9);
    };
    /** Net cords with a dark under-pass so white twine also reads on pale floors. */
    const cords = (gr: PIXI.Graphics, lines: Pt[][]) => {
      for (const [width, color, alpha] of [[2.4, P.ink, 0.2], [1.1, twineCol, 0.8]] as const) {
        gr.lineStyle(width, color, alpha);
        for (const l of lines) path(gr, l);
      }
    };
    const panel = (gr: PIXI.Graphics, pts: Pt[], color: number, alpha: number) => {
      gr.lineStyle(0);
      gr.beginFill(color, alpha);
      gr.drawPolygon(pts.flat());
      gr.endFill();
    };

    // Trapezoid side net: full depth on the ground, narrowing to the roof depth at the top.
    const sideNet = (gr: PIXI.Graphics, y: number) => {
      const p = (s: number, t: number) => at(s * (GOAL_D + (ROOF_D - GOAL_D) * t), y, t * GOAL_Z);
      panel(gr, [p(0, 0), p(1, 0), p(1, 1), p(0, 1)], isCyber ? teamCol : P.ink, 0.1);
      const lines: Pt[][] = [];
      for (let i = 1; i < 6; i++) lines.push([p(i / 6, 0), p(i / 6, 1)]);
      for (let i = 1; i < 9; i++) lines.push([p(0, i / 9), p(1, i / 9)]);
      cords(gr, lines);
    };

    // Roof + sloping back net as one cloth. v: 0 crossbar -> ROOF_V back ridge -> 1 ground.
    const rows = 20;
    const cols = 12;
    const ROOF_V = 0.25;
    const cloth = (u: number, v: number): Pt => {
      const y = -half + GOAL_H * u;
      const distY = y - hitY;
      const push = bulge * Math.exp(-(distY * distY) / 5200) * Math.sin(Math.PI * v);
      const slack = Math.sin(Math.PI * u);
      if (v <= ROOF_V) {
        const t = v / ROOF_V;
        return at(ROOF_D * t + push, y, GOAL_Z - 5 * slack * Math.sin(Math.PI * t));
      }
      const t = (v - ROOF_V) / (1 - ROOF_V);
      const sag = 6 * slack * Math.sin(Math.PI * t);
      return at(ROOF_D + (GOAL_D - ROOF_D) * t - sag + push, y, GOAL_Z * (1 - t));
    };

    // --- Behind the players and ball: ground shadow, far side, base frame ---
    panel(g, [at(0, -half, 0), at(GOAL_D + 8, -half + 8, 0), at(GOAL_D + 8, half + 12, 0), at(0, half + 6, 0)], P.ink, 0.24);
    sideNet(g, -half);
    const base = isCyber ? teamCol : shade(teamCol, 1.08);
    tube(g, [at(0, -half, 0), at(GOAL_D, -half, 0), at(GOAL_D, half, 0), at(0, half, 0)], 5, base);
    const metal = isCyber ? teamCol : 0xf4f5f2;
    tube(g, [at(GOAL_D, -half, 0), at(ROOF_D, -half, GOAL_Z), at(0, -half, GOAL_Z)], 4, metal);
    tube(g, [at(0, -half, 0), at(0, -half, GOAL_Z)], 8, metal);

    // --- In front of anything inside the goal: cloth, near side, near post and crossbar ---
    const lines: Pt[][] = [];
    for (let c = 1; c < cols; c++) lines.push(Array.from({ length: rows + 1 }, (_, r) => cloth(r / rows, c / cols)));
    for (let r = 1; r < rows; r++) lines.push(Array.from({ length: cols + 1 }, (_, c) => cloth(r / rows, c / cols)));
    cords(topG, lines);
    sideNet(topG, half);
    tube(topG, [at(GOAL_D, half, 0), at(ROOF_D, half, GOAL_Z), at(0, half, GOAL_Z)], 4, metal);
    tube(topG, [at(0, half, 0), at(0, half, GOAL_Z), at(0, -half, GOAL_Z)], 8, metal);
  };

  drawSingleGoal(false);
  drawSingleGoal(true);
}
