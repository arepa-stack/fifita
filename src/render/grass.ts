import { stream } from './palette';

/** Turf is drawn at 2x so individual blades stay crisp on zoom / hi-dpi screens. */
export const TURF_RES = 2;

const TILE = 512;

/** Seamless tile of individually drawn blades: dark undergrowth first, sunlit tips last. */
function bladeTile(seed: number, count: number, lean: number, light: number, soil: string | null): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const ctx = c.getContext('2d')!;
  const rnd = stream(seed);
  if (soil) {
    ctx.fillStyle = soil;
    ctx.fillRect(0, 0, TILE, TILE);
  }
  ctx.lineCap = 'round';

  for (let i = 0; i < count; i++) {
    const depth = i / count;
    const x = rnd() * TILE;
    const y = rnd() * TILE;
    // Short, fine and close in tone: from the stands turf reads as a soft carpet, not as separate leaves
    const len = 3 + rnd() * 4;
    const tipX = (rnd() - 0.5) * 3 + lean;
    const hue = 98 + rnd() * 10;
    const sat = 43 + rnd() * 6;
    const lum = light * (31 + depth * 3 + rnd() * 5);
    ctx.strokeStyle = `hsl(${hue}, ${sat}%, ${lum}%)`;
    ctx.lineWidth = 0.9 + rnd() * 0.8;

    // Repeat blades that cross an edge on the opposite side so the tile has no seam.
    for (const dx of [-TILE, 0, TILE]) {
      if (x + dx < -20 || x + dx > TILE + 20) continue;
      for (const dy of [0, TILE]) {
        if (y + dy > TILE + 20) continue;
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy);
        ctx.quadraticCurveTo(x + dx + tipX * 0.2, y + dy - len * 0.65, x + dx + tipX, y + dy - len);
        ctx.stroke();
      }
    }
  }
  return c;
}

function turfPattern(ctx: CanvasRenderingContext2D, tile: HTMLCanvasElement): CanvasPattern {
  const p = ctx.createPattern(tile, 'repeat')!;
  p.setTransform(new DOMMatrix().scale(1 / TURF_RES));
  return p;
}

let roughTile: HTMLCanvasElement | null = null;

/** Unmown, darker grass surrounding the pitch. */
export function roughGrassTile(): HTMLCanvasElement {
  return (roughTile ??= bladeTile(11, 26000, 0, 0.78, '#2f5a26'));
}

export function fillRoughGrass(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = turfPattern(ctx, roughGrassTile());
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

/** Mown pitch: alternating roller stripes, uneven growth and worn, muddy high-traffic zones. */
export function paintTurf(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const rnd = stream(202);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // The roller bends blades in opposite directions, so stripes differ in lean and brightness.
  const stripes = 12;
  const sw = w / stripes;
  const mown = [
    turfPattern(ctx, bladeTile(21, 26000, 1.5, 1.1, '#428036')),
    turfPattern(ctx, bladeTile(22, 26000, -1.5, 0.97, '#3a7230')),
  ];
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = mown[i % 2]!;
    ctx.fillRect(x + i * sw, y, sw + 0.5, h);
  }

  // Large soft patches break up the tile repetition.
  const patch = (cx: number, cy: number, r: number, rgb: string, alpha: number) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${rgb}, ${alpha})`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  const tones = ['20, 60, 20', '170, 200, 90', '110, 180, 70'];
  for (let i = 0; i < 70; i++) {
    patch(x + rnd() * w, y + rnd() * h, 50 + rnd() * 120, tones[i % 3]!, 0.03 + rnd() * 0.04);
  }

  // Trampled turf: straw and soil blades clustered around goalmouths and kick-off.
  const wear = (cx: number, cy: number, rx: number, ry: number, count: number) => {
    const spread = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
    for (let i = 0; i < count; i++) {
      const px = cx + spread() * rx;
      const py = cy + spread() * ry;
      ctx.strokeStyle = `hsla(${34 + rnd() * 26}, ${30 + rnd() * 12}%, ${34 + rnd() * 14}%, 0.35)`;
      ctx.lineWidth = 0.6 + rnd() * 0.7;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + (rnd() - 0.5) * 5, py - 1.5 - rnd() * 4);
      ctx.stroke();
    }
  };
  wear(x + 28, y + h / 2, 60, 90, 1300);
  wear(x + w - 28, y + h / 2, 60, 90, 1300);
  wear(x + w / 2, y + h / 2, 50, 40, 400);
  ctx.restore();
}

/** Paints chalk onto the grass: `draw` renders the markings, then blades poke through them. */
export function paintChalk(ctx: CanvasRenderingContext2D, draw: (layer: CanvasRenderingContext2D) => void): void {
  const c = document.createElement('canvas');
  c.width = ctx.canvas.width;
  c.height = ctx.canvas.height;
  const layer = c.getContext('2d')!;
  layer.scale(TURF_RES, TURF_RES);
  draw(layer);
  layer.globalCompositeOperation = 'destination-out';
  layer.globalAlpha = 0.28;
  layer.fillStyle = turfPattern(layer, bladeTile(33, 3600, 0, 1, null));
  layer.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(c, 0, 0, c.width / TURF_RES, c.height / TURF_RES);
}
