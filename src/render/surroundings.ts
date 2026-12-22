import * as PIXI from 'pixi.js';
import { roughGrassTile, TURF_RES } from './grass';
import { shade, stream } from './palette';
import type { MapThemeId } from './stadiumView';

type Ctx = CanvasRenderingContext2D;
type Rnd = () => number;

function canvas(w: number, h: number, scale: number): { c: HTMLCanvasElement; ctx: Ctx } {
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  return { c, ctx };
}

const toTexture = (c: HTMLCanvasElement, resolution: number) =>
  PIXI.Texture.from(c, { resolution, mipmap: PIXI.MIPMAP_MODES.ON });

// ==========================================================
// TREES
// ==========================================================
const TREE_W = 220;
const TREE_H = 250;
const TREE_BASE_Y = 226;

function groundShadow(ctx: Ctx, rx: number): void {
  ctx.save();
  ctx.translate(TREE_W / 2 + 10, TREE_BASE_Y);
  ctx.scale(1, 0.26);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, 'rgba(8, 18, 6, 0.6)');
  g.addColorStop(1, 'rgba(8, 18, 6, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
}

/** Clumps of individual leaves, lit from the top-left like the ball and the goals. */
function foliage(ctx: Ctx, rnd: Rnd, cx: number, cy: number, rx: number, ry: number, clumps: number, hue: number): void {
  const list = Array.from({ length: clumps }, () => {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * 0.78;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.26 + rnd() * 0.16 };
  }).sort((a, b) => b.y - a.y); // upper clumps overlap the shaded lower ones

  for (const c of list) {
    for (let i = 0; i < 190; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd());
      const lx = Math.cos(a) * d;
      const ly = Math.sin(a) * d;
      const light = -(lx * 0.45 + ly * 0.8) * 0.6 - (c.x * 0.4 + c.y * 0.75) * 0.5;
      const lum = Math.max(8, 23 + light * 17 + (rnd() - 0.5) * 9);
      ctx.fillStyle = `hsl(${hue + light * -14 + (rnd() - 0.5) * 14}, ${36 + rnd() * 16}%, ${lum}%)`;
      ctx.beginPath();
      ctx.ellipse(
        cx + (c.x + lx * c.r) * rx,
        cy + (c.y + ly * c.r) * ry,
        1.5 + rnd() * 1.9,
        0.8 + rnd() * 0.9,
        rnd() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
}

function bark(ctx: Ctx, rnd: Rnd, pts: [number, number][], from: number, to: number): void {
  const n = pts.length - 1;
  for (let i = 0; i <= n * 14; i++) {
    const t = i / (n * 14);
    const k = Math.min(n - 1, Math.floor(t * n));
    const f = t * n - k;
    const x = pts[k]![0] + (pts[k + 1]![0] - pts[k]![0]) * f;
    const y = pts[k]![1] + (pts[k + 1]![1] - pts[k]![1]) * f;
    const w = from + (to - from) * t;
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
    const l = 26 + rnd() * 8;
    g.addColorStop(0, `hsl(30, 24%, ${l + 14}%)`);
    g.addColorStop(1, `hsl(26, 26%, ${l - 14}%)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - w, y - 1.5, w * 2, 4);
  }
}

function drawBroadleaf(seed: number, hue: number): PIXI.Texture {
  const { c, ctx } = canvas(TREE_W, TREE_H, 2);
  const rnd = stream(seed);
  const m = TREE_W / 2;
  groundShadow(ctx, 92);
  bark(ctx, rnd, [[m, TREE_BASE_Y], [m - 3, 180], [m + 2, 120]], 9, 5);
  bark(ctx, rnd, [[m, 165], [m - 28, 118]], 4, 2);
  bark(ctx, rnd, [[m, 158], [m + 30, 112]], 4, 2);
  foliage(ctx, rnd, m, 92, 88, 76, 34, hue);
  return toTexture(c, 2);
}

function drawBush(seed: number): PIXI.Texture {
  const { c, ctx } = canvas(TREE_W, TREE_H, 2);
  const rnd = stream(seed);
  groundShadow(ctx, 62);
  foliage(ctx, rnd, TREE_W / 2, TREE_BASE_Y - 20, 48, 24, 13, 98);
  return toTexture(c, 2);
}

function drawPalm(seed: number, lean: number): PIXI.Texture {
  const { c, ctx } = canvas(TREE_W, TREE_H, 2);
  const rnd = stream(seed);
  const topX = TREE_W / 2 + lean;
  const topY = 84;
  groundShadow(ctx, 70);
  bark(ctx, rnd, [[TREE_W / 2, TREE_BASE_Y], [TREE_W / 2 + lean * 0.2, 170], [TREE_W / 2 + lean * 0.6, 120], [topX, topY]], 6.5, 4);

  ctx.lineCap = 'round';
  const fronds = 19;
  for (let i = 0; i < fronds; i++) {
    // Lower, darker fronds first; the crown's bright top fronds last.
    const depth = i / fronds;
    const dir = i % 2 ? 1 : -1;
    const reach = dir * (30 + rnd() * 58) * (1 - depth * 0.35);
    const rise = -8 - depth * 52 - rnd() * 14;
    const drop = 46 - depth * 52 + rnd() * 14;
    for (let s = 0; s <= 30; s++) {
      const t = s / 30;
      const x = topX + reach * t;
      const y = topY + rise * 2 * t * (1 - t) + drop * t * t;
      const len = (5 + 17 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.12))) * (0.9 + rnd() * 0.2);
      for (const side of [-1, 1]) {
        const lum = 15 + depth * 20 + (side < 0 ? 7 : 0) + rnd() * 6;
        ctx.strokeStyle = `hsl(${88 + rnd() * 16}, 44%, ${lum}%)`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dir * len * 0.55, y + (side < 0 ? -len * 0.28 : len * 0.8));
        ctx.stroke();
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#6b4524' : '#4c2f18';
    ctx.beginPath();
    ctx.arc(topX - 6 + i * 4, topY + 5 + (i % 2) * 3, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c, 2);
}

let trees: { leafy: PIXI.Texture[]; palm: PIXI.Texture[]; bush: PIXI.Texture } | null = null;

function plant(layer: PIXI.Container, tex: PIXI.Texture, x: number, y: number, scale: number): void {
  const sp = new PIXI.Sprite(tex);
  sp.anchor.set(0.5, TREE_BASE_Y / TREE_H);
  sp.position.set(x, y);
  sp.scale.set(scale);
  sp.zIndex = y;
  layer.addChild(sp);
}

function plantForest(layer: PIXI.Container): void {
  trees ??= {
    leafy: [drawBroadleaf(3, 100), drawBroadleaf(17, 92), drawBroadleaf(29, 108)],
    palm: [drawPalm(41, 14), drawPalm(53, -18)],
    bush: drawBush(61),
  };
  const { leafy, palm, bush } = trees;
  const rnd = stream(77);
  const any = () => leafy[Math.floor(rnd() * leafy.length)]!;

  // Gaps between the stands and the four corners.
  for (const s of [-1, 1]) {
    plant(layer, palm[s > 0 ? 0 : 1]!, s * 220, -398, 0.78);
    plant(layer, bush, s * 196, -388, 0.6);
    plant(layer, bush, s * 220, 420, 0.8);
    // Beside the goals, where neither the HUD nor the stands hide them.
    plant(layer, any(), s * 790, -300, 1);
    plant(layer, any(), s * 706, -262, 0.95);
    plant(layer, palm[s > 0 ? 1 : 0]!, s * 652, -196, 0.85);
    plant(layer, any(), s * 768, -188, 0.9);
    plant(layer, bush, s * 700, -178, 0.8);
    plant(layer, bush, s * 632, 214, 0.7);
    plant(layer, any(), s * 790, 330, 1);
    plant(layer, palm[s > 0 ? 0 : 1]!, s * 664, 338, 0.9);
    plant(layer, any(), s * 716, 402, 0.95);
    plant(layer, bush, s * 650, 372, 0.8);
  }
  // Forest closing the horizon behind the stands.
  for (let ring = 0; ring < 3; ring++) {
    for (let x = -1250; x <= 1250; x += 105) {
      const jx = x + (rnd() - 0.5) * 60;
      plant(layer, any(), jx, -545 - ring * 85 + rnd() * 30, 0.9 + rnd() * 0.3);
      plant(layer, any(), jx, 690 + ring * 85 + rnd() * 30, 0.9 + rnd() * 0.3);
    }
    for (let y = -460; y <= 620; y += 88) {
      for (const s of [-1, 1]) {
        plant(layer, any(), s * (925 + ring * 105 + rnd() * 40), y + rnd() * 40, 0.85 + rnd() * 0.3);
      }
    }
  }
}

// ==========================================================
// CROWD
// ==========================================================
const CELL_W = 40;
const CELL_H = 54;
const FAN_RES = 3;
const LOOKS = 24;
type View = 'front' | 'back' | 'side';
const VIEWS: View[] = ['front', 'back', 'side'];

const SKINS = ['#f3cfa8', '#e3b186', '#c98f62', '#a06a41', '#7a4b2c', '#573319'];
const HAIRS = ['#17120f', '#2c1c12', '#4a2e1a', '#7a5230', '#b98d4f', '#8c8c8c'];
const NEUTRAL = ['#e9e9e4', '#27324d', '#d9a92f', '#5c636b', '#3f6b45', '#1f1f24', '#8a4f7d', '#b9c7d6'];

/** Looks 0-7 wear home teal, 8-15 rival red, the rest everyday clothes. */
const fanSide = (look: number): 'home' | 'away' | null => (look < 8 ? 'home' : look < 16 ? 'away' : null);

function drawFan(ctx: Ctx, look: number, view: View, cheer: boolean): void {
  const rnd = stream(500 + look); // same seed in every pose, so a fan keeps their looks
  const skin = SKINS[Math.floor(rnd() * SKINS.length)]!;
  const hair = HAIRS[Math.floor(rnd() * HAIRS.length)]!;
  const side = fanSide(look);
  const shirt = side === 'home' ? ['#3f9aa0', '#2f7d86'][look % 2]! : side === 'away' ? ['#d9403f', '#b32f35'][look % 2]! : NEUTRAL[look % 8]!;
  const longHair = rnd() < 0.4;
  const cap = !longHair && rnd() < 0.3;
  const scarf = side !== null && rnd() < 0.45;
  const wide = 9 + rnd() * 2;
  const m = CELL_W / 2;
  const headY = 23;
  const turn = view === 'side' ? 1.8 : 0;

  // Arms: raised behind the head when cheering, resting along the body otherwise.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const arm = (s: number) => {
    const pts: [number, number][] = cheer
      ? [[m + s * (wide - 1.5), 35], [m + s * (wide + 3.5), 25], [m + s * (wide + 1), 12]]
      : [[m + s * (wide - 1), 35], [m + s * (wide + 1), 43], [m + s * (wide - 4), 48]];
    const line = (from: number, color: string, w: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      pts.slice(from).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    };
    line(1, skin, 3.2);
    line(0, skin, 3.2);
    ctx.strokeStyle = shirt;
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.moveTo(...pts[0]!);
    ctx.lineTo((pts[0]![0] + pts[1]![0] * 2) / 3, (pts[0]![1] + pts[1]![1] * 2) / 3);
    ctx.stroke();
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(...pts[2]!, 2.1, 0, Math.PI * 2);
    ctx.fill();
  };
  arm(-1);
  arm(1);

  if (longHair) {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.roundRect(m - 6.4 - turn * 0.6, headY - 4, 12.8, 15, 5);
    ctx.fill();
  }

  // Torso with side light
  const body = ctx.createLinearGradient(m - wide, 0, m + wide, 0);
  body.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  body.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
  body.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  for (const fill of [shirt, body]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(m - wide, 31, wide * 2, 23, [6.5, 6.5, 2, 2]);
    ctx.fill();
  }
  if (side && view === 'back') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = '900 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(1 + (look * 7) % 11), m, 46);
  }

  // Neck, head
  ctx.fillStyle = skin;
  ctx.fillRect(m - 2.3, 27, 4.6, 5.5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.fillRect(m - 2.3, 28.6, 4.6, 1.8);
  const face = ctx.createRadialGradient(m - 2, headY - 2, 1, m, headY, 8.5);
  face.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  face.addColorStop(1, 'rgba(40, 15, 10, 0.38)');
  for (const fill of [skin, face]) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(m, headY, 5.4, 6.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (view !== 'back') {
    const fx = m + turn;
    ctx.fillStyle = '#1d1412';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(fx + s * 2.1, headY, 0.75, 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = cheer ? '#5b1d1d' : 'rgba(110, 45, 40, 0.8)';
    ctx.beginPath();
    ctx.ellipse(fx, headY + 3.4, cheer ? 1.7 : 1.5, cheer ? 1.5 : 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hair or cap
  const top = cap ? shirt : hair;
  ctx.fillStyle = top;
  ctx.beginPath();
  if (view === 'back') ctx.ellipse(m, headY - 0.8, 5.9, 6.6, 0, 0, Math.PI * 2);
  else ctx.ellipse(m - turn * 0.5, headY - 2.2, 5.9, 5.4, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  if (cap && view !== 'back') {
    ctx.beginPath();
    ctx.ellipse(m + turn * 1.6, headY - 2.2, 5.4, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.ellipse(m - 2, headY - 5, 2.4, 1.3, -0.4, 0, Math.PI * 2);
  ctx.fill();

  if (scarf) {
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f4f1e6' : side === 'home' ? '#1f5f68' : '#8c1f28';
      ctx.fillRect(m - 6 + i * 2, 30, 2, 3.6);
    }
  }
}

let atlas: PIXI.Texture[] | null = null;
const fanFrame = (view: View, cheer: boolean, look: number) =>
  atlas![(VIEWS.indexOf(view) * 2 + Number(cheer)) * LOOKS + look]!;

function buildAtlas(): PIXI.Texture[] {
  const { c, ctx } = canvas(CELL_W * LOOKS, CELL_H * 6, FAN_RES);
  const frames: PIXI.Texture[] = [];
  const base = PIXI.BaseTexture.from(c, { resolution: FAN_RES, mipmap: PIXI.MIPMAP_MODES.ON });
  for (let row = 0; row < 6; row++) {
    for (let look = 0; look < LOOKS; look++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(look * CELL_W, row * CELL_H, CELL_W, CELL_H);
      ctx.clip();
      ctx.translate(look * CELL_W, row * CELL_H);
      drawFan(ctx, look, VIEWS[row >> 1]!, row % 2 === 1);
      ctx.restore();
      frames.push(new PIXI.Texture(base, new PIXI.Rectangle(look * CELL_W, row * CELL_H, CELL_W, CELL_H)));
    }
  }
  base.update();
  return frames;
}

export interface Fan {
  sp: PIXI.Sprite;
  baseY: number;
  phase: number;
  side: 'home' | 'away' | null;
  calm: PIXI.Texture;
  cheer: PIXI.Texture;
}

const STAND_COLORS: Record<MapThemeId, { concrete: number; seat: number }> = {
  clasica: { concrete: 0x9a8577, seat: 0xb5562f },
  selva: { concrete: 0x8f948f, seat: 0x2f6d8c },
  despensa: { concrete: 0x9fb3c4, seat: 0x3d78a8 },
  cyberpunk: { concrete: 0x232a45, seat: 0x5b2a86 },
};

const NORTH_Y = -398;
const SOUTH_Y = 394;
const SIDE_X = 676;
const SECTIONS: [number, number][] = [[-600, -270], [-170, 170], [270, 600]];

/** Builds stands, spectators and (in Selva) grass and forest around the pitch. Returns the fans to animate. */
export function buildSurroundings(theme: MapThemeId, ground: PIXI.Container, layer: PIXI.Container): Fan[] {
  atlas ??= buildAtlas();
  layer.sortableChildren = true;
  const { concrete, seat } = STAND_COLORS[theme];
  const rnd = stream(909);
  const fans: Fan[] = [];

  if (theme === 'selva') {
    const grass = new PIXI.TilingSprite(toTexture(roughGrassTile(), TURF_RES), 3200, 3200);
    grass.anchor.set(0.5);
    ground.addChildAt(grass, 0);
    plantForest(layer);
  }

  const addFan = (x: number, y: number, z: number, view: View, homeBias: number, mirror = false) => {
    if (rnd() < 0.09) return; // empty seat
    const r = rnd();
    const group = r < 0.3 ? 16 : rnd() < homeBias ? 0 : 8;
    const look = group + Math.floor(rnd() * 8);
    const calm = fanFrame(view, false, look);
    const sp = new PIXI.Sprite(calm);
    sp.anchor.set(0.5, 1);
    sp.position.set(x + (rnd() - 0.5) * 4, y - z);
    sp.scale.set(mirror ? -0.92 : 0.92, 0.92 + rnd() * 0.1);
    sp.zIndex = y;
    layer.addChild(sp);
    fans.push({ sp, baseY: y - z, phase: rnd() * Math.PI * 2, side: fanSide(look), calm, cheer: fanFrame(view, true, look) });
  };

  /** One concrete step, with a lit tread, a shaded riser and a row of seats. */
  const step = (x: number, y: number, w: number, h: number, z: number, vertical: boolean) => {
    const g = new PIXI.Graphics();
    g.beginFill(shade(concrete, 0.55)).drawRect(x, y - z, w, h + 9).endFill();
    g.beginFill(concrete).drawRect(x, y - z, w, h).endFill();
    g.beginFill(0xffffff, 0.2).drawRect(x, y - z, w, 1.5).endFill();
    const n = Math.floor((vertical ? h : w) / 24);
    for (let i = 0; i < n; i++) {
      const sx = vertical ? x + 7 : x + i * 24 + 4;
      const sy = vertical ? y - z + i * 24 + 5 : y - z + 3;
      g.beginFill(shade(seat, 0.6)).drawRoundedRect(sx, sy + 3, 17, 12, 3).endFill();
      g.beginFill(seat).drawRoundedRect(sx, sy, 17, 11, 3).endFill();
    }
    g.zIndex = y - 1;
    layer.addChild(g);
  };
  const rail = (x0: number, x1: number, y: number) => {
    const g = new PIXI.Graphics();
    g.lineStyle(2, 0x1e2226, 0.55);
    for (let x = x0; x <= x1 + 0.1; x += (x1 - x0) / 8) g.moveTo(x, y).lineTo(x, y - 15);
    g.lineStyle(3, 0xd6dadd, 1).moveTo(x0, y - 15).lineTo(x1, y - 15);
    g.zIndex = y;
    layer.addChild(g);
  };

  for (const [x0, x1] of SECTIONS) {
    const bias = 0.5 - (x0 + x1) / 1800; // home fans gather on the left, rivals on the right
    for (let k = 5; k >= 0; k--) {
      // Rows climb away from the pitch: farther (smaller y) and higher.
      step(x0, NORTH_Y - k * 14, x1 - x0, 24, k * 9, false);
      for (let x = x0 + 13; x < x1 - 6; x += 24) addFan(x, NORTH_Y - k * 14 + 13, k * 9, 'front', bias);
    }
    rail(x0, x1, NORTH_Y + 17);
    for (let k = 0; k < 6; k++) {
      step(x0, SOUTH_Y + k * 28, x1 - x0, 28, k * 8, false);
      for (let x = x0 + 13; x < x1 - 6; x += 24) addFan(x, SOUTH_Y + k * 28 + 14, k * 8, 'back', bias);
    }
  }
  // In Selva the side stands sit behind the goals only, leaving room for trees.
  const [sideTop, sideRows] = theme === 'selva' ? [-160, 14] : [-290, 25];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const x = s * (SIDE_X + 15 + k * 30);
      step(x - 15, sideTop, 30, sideRows * 24, k * 7, true);
      for (let i = 0; i < sideRows; i++) {
        const y = sideTop + i * 24 + (k % 2 ? 18 : 28); // staggered so nobody sits right behind another
        addFan(x, y, k * 7, 'side', s < 0 ? 0.9 : 0.1, s > 0);
      }
    }
  }
  return fans;
}

/** Idle sway most of the time; when `scorer` is set, that side (and most neutrals) jumps with arms up. */
export function updateCrowd(fans: Fan[], timeSec: number, scorer: 'home' | 'away' | null): void {
  for (const f of fans) {
    const party = scorer !== null && (f.side === scorer || (f.side === null && f.phase > 2));
    // A few supporters are always up on their feet, taking turns.
    const lively = party || Math.sin(timeSec * 0.55 + f.phase * 7) > 0.975;
    f.sp.texture = lively ? f.cheer : f.calm;
    f.sp.y = f.baseY - (lively ? Math.abs(Math.sin(timeSec * 7 + f.phase)) * (party ? 11 : 5) : Math.sin(timeSec * 1.6 + f.phase) * 0.6);
  }
}
