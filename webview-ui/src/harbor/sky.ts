import { mixColor } from "./colors";
import type { SkyPalette, TimeOfDay } from "./daylight";
import { PIXEL_W, SKY_TOP } from "./palette";

export function drawStarsOverlay(ctx: CanvasRenderingContext2D, frame: number, sky: SkyPalette) {
  if (sky.starsAlpha < 0.02) return;
  // Only above hill line (y < 85) so stars never paint on mountains. A higher sky has more of them.
  const top = Math.min(0, SKY_TOP);
  for (let i = 0; i < 60 * (80 - top) / 80; i++) {
    const x = (i * 47) % PIXEL_W;
    const y = top + (i * 17) % (80 - top);
    const tw = ((frame + i * 9) % 90) / 90;
    if (tw < 0.5) continue;
    ctx.fillStyle = `rgba(255,255,230,${sky.starsAlpha.toFixed(2)})`;
    ctx.fillRect(x, y, 1, 1);
  }
}

export function drawClouds(ctx: CanvasRenderingContext2D, frame: number, sky: SkyPalette) {
  // In fog nobody sees one of them.
  if (sky.haze > 0.3) return;
  // Tint clouds darker at night
  const tint = sky.cloudTint;
  const t = frame * 0.15;
  // They come in again on the left. Their places are those of a sky 640 wide, and a wider one spreads them.
  const way = PIXEL_W + 120;
  const spread = Math.max(1, way / 760);
  const clouds = [
    { x: 30, y: 26, w: 50, puffs: 4 },
    { x: 180, y: 18, w: 38, puffs: 3 },
    { x: 310, y: 34, w: 60, puffs: 5 },
    { x: 470, y: 22, w: 44, puffs: 4 },
    { x: 580, y: 14, w: 30, puffs: 3 }
  ];
  for (const c of clouds) {
    const dx = ((c.x * spread + t) % way) - 60;
    cloudShape(ctx, dx, c.y, c.w, c.puffs, tint);
  }
}

function cloudShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  puffs: number,
  tint: number = 0
) {
  // Tint > 0 darkens cloud (night/sunset).
  const baseColor = tint > 0 ? mixColor("#ffffff", "#1a2040", tint) : "#ffffff";
  const shadowColor = tint > 0 ? mixColor("rgb(150,180,205)", "#0a1020", tint) : "rgb(150,180,205)";
  const baseY = y + 6;
  const puffW = Math.floor(w / puffs) + 4;
  // Shadow layer
  ctx.fillStyle = shadowColor;
  for (let i = 0; i < puffs; i++) {
    const px = x + Math.floor(i * (w / puffs));
    const r = 4 + (i % 2);
    fillEllipse(ctx, px + puffW / 2, baseY + 2, puffW / 2, r);
  }
  // Body
  ctx.fillStyle = baseColor;
  for (let i = 0; i < puffs; i++) {
    const px = x + Math.floor(i * (w / puffs));
    const r = 5 + ((i * 7) % 3);
    const cy = baseY - (i % 2) * 2;
    fillEllipse(ctx, px + puffW / 2, cy, puffW / 2, r);
  }
  // Highlight (skip when very dark)
  if (tint < 0.6) {
    ctx.fillStyle = baseColor;
    for (let i = 0; i < puffs; i++) {
      const px = x + Math.floor(i * (w / puffs));
      fillEllipse(ctx, px + puffW / 2, baseY - 4, puffW / 3, 2);
    }
  }
}

function fillEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number
) {
  // Pixel-grid ellipse via per-row spans.
  const rxi = Math.max(1, Math.floor(rx));
  const ryi = Math.max(1, Math.floor(ry));
  for (let dy = -ryi; dy <= ryi; dy++) {
    const k = Math.sqrt(1 - (dy * dy) / (ryi * ryi));
    const span = Math.floor(rxi * k);
    ctx.fillRect(Math.floor(cx) - span, Math.floor(cy) + dy, span * 2, 1);
  }
}

export function drawNightSky(ctx: CanvasRenderingContext2D, frame: number, tod: TimeOfDay, { starsAlpha }: SkyPalette) {
  // Clouds that hide the stars hide these, too.
  if (!starsAlpha) return;
  drawShootingStars(ctx, frame, tod);
  drawAurora(ctx, frame, tod);
}

function drawShootingStars(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night" && tod !== "dusk") return;
  // A single shooting star every 24 seconds.
  const cycle = 720;
  const phase = frame % cycle;
  if (phase > 60) return;
  const seed = Math.floor(frame / cycle);
  const startX = (seed * 71) % PIXEL_W;
  const startY = 10 + (seed * 13) % 50;
  const t = phase / 60;
  const x = startX + t * 80;
  const y = startY + t * 40;
  // Trail
  for (let i = 0; i < 8; i++) {
    const a = 1 - i / 8;
    ctx.fillStyle = `rgba(255,255,230,${(a * (1 - t)).toFixed(2)})`;
    ctx.fillRect(Math.floor(x - i * 3), Math.floor(y - i * 1.5), 2, 1);
  }
}

function drawAurora(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night") return;
  // Rare: only on ~1 in 8 cycles, very subtle high-sky glow.
  const seed = Math.floor(frame / 9000);
  if (seed % 8 !== 0) return;
  // It waves in steps, each of them a few pixels wide.
  const steps: { x: number; y: number; w: number }[] = [];
  for (let x = 0; x < PIXEL_W; x++) {
    const y = Math.floor(14 + Math.sin(x * 0.02 + frame * 0.012) * 3 + Math.sin(x * 0.05 + frame * 0.018) * 1.5);
    const step = steps.at(-1);
    if (step?.y === y) step.w++;
    else steps.push({ x, y, w: 1 });
  }
  // Thin band, soft fade
  for (let dy = 0; dy < 12; dy++) {
    const green = 1 - dy / 12;
    const [r, g, b] = [80 + green * 60, 80 + green * 200, 220 - green * 100].map(Math.floor);
    ctx.fillStyle = `rgba(${r},${g},${b},${(green * 0.08).toFixed(3)})`;
    for (const { x, y, w } of steps) ctx.fillRect(x, y + dy, w, 1);
  }
}
