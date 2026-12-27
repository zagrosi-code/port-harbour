import { mixColor, parseColor } from "./colors";
import type { SkyPalette } from "./daylight";
import { PIXEL_W, SKY_TOP, ZONE } from "./palette";

/** The view behind the town. It changes only with the light. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  paintBands(ctx, 0, ZONE.skyHeight, SKY_BANDS, (t) => mixColor(sky.skyHigh, sky.skyLow, t));
  ctx.fillStyle = sky.skyHigh;
  if (SKY_TOP < 0) ctx.fillRect(0, SKY_TOP, PIXEL_W, -SKY_TOP);
  if (sky.overcast < 0.5) drawSun(ctx, sky);
  drawHills(ctx, sky);
  drawAtmosphericFog(ctx, sky);
}

const SKY_BANDS = 11;

/** Goes from one colour to another in steps, as pixels do: each band begins with a row in which every other pixel is of the last one. */
export function paintBands(ctx: CanvasRenderingContext2D, top: number, height: number, bands: number, colorAt: (t: number) => string) {
  for (let band = 0; band < bands; band++) {
    const y = top + Math.round(height * band / bands);
    ctx.fillStyle = colorAt(band / (bands - 1));
    ctx.fillRect(0, y, PIXEL_W, Math.round(height / bands) + 1);
    if (!band) continue;
    for (const [row, step] of [[-1, 4], [-2, 8]]) {
      for (let x = (band * 3 + row * 2) & 3; x < PIXEL_W; x += step) ctx.fillRect(x, y + row, step / 4, 1);
    }
    for (let x = band & 1; x < PIXEL_W; x += 2) ctx.fillRect(x, y - 1, 1, 1);
  }
}

/** A disc on the grid */
export function fillDisc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  for (let y = -r; y <= r; y++) {
    const span = Math.floor(Math.sqrt(r * r - y * y) + 0.3);
    ctx.fillRect(Math.round(cx) - span, Math.round(cy) + y, span * 2 + 1, 1);
  }
}

function drawSun(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  const cx = sky.sunX;
  const cy = sky.sunY;
  // Only render glow if visible above horizon
  if (cy < 140) {
    ctx.fillStyle = sky.sunGlow;
    for (const r of [20, 16]) {
      ctx.globalAlpha = 0.22;
      fillDisc(ctx, cx, cy, r);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = sky.sunColor;
    for (let yy = -12; yy <= 12; yy++) {
      const span = Math.floor(Math.sqrt(144 - yy * yy));
      ctx.fillRect(cx - span, cy + yy, span * 2, 1);
    }
  } else {
    // The crescent of the moon, high in the sky
    const mx = sky.sunX;
    const my = 60;
    // Halo
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = "#dcdcff";
    fillDisc(ctx, mx, my, 15);
    ctx.globalAlpha = 1;
    // As much of the body as its shadow leaves
    ctx.fillStyle = "#f4f4ff";
    for (let yy = -9; yy <= 9; yy++) {
      const span = Math.floor(Math.sqrt(81 - yy * yy));
      const from = Math.abs(yy) > 8 ? -span : Math.max(-span, Math.floor(Math.sqrt(64 - yy * yy)) - 3);
      ctx.fillRect(mx + from, my + yy, span - from, 1);
    }
  }
}

function drawHills(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  ctx.fillStyle = sky.hillFar;
  drawHillBand(ctx, 96, 18, 0.012, 0);
  ctx.fillStyle = sky.hillMid;
  drawHillBand(ctx, 112, 14, 0.018, 130);
}

function drawHillBand(
  ctx: CanvasRenderingContext2D,
  baseY: number,
  amp: number,
  freq: number,
  phase: number
) {
  for (let x = 0; x < PIXEL_W; x += 2) {
    const y = Math.round(
      baseY -
      Math.sin(x * freq + phase) * amp * 0.6 -
      Math.sin(x * freq * 2.7 + phase * 0.5) * amp * 0.3 -
      Math.sin(x * freq * 5.1 + phase) * amp * 0.1
    );
    ctx.fillRect(x, y, 2, ZONE.skyHeight + 20 - y);
  }
}

function drawAtmosphericFog(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  // Wispy fog: many short translucent horizontal streaks at varied y/length.
  const bandTop = 118;
  const bandH = 26;
  const fogColor = mixColor(sky.skyLow, "#ffffff", 0.55);
  const [fr, fg, fb] = parseColor(fogColor);
  for (let i = 0; i < 90; i++) {
    const y = bandTop + ((i * 17) % bandH);
    const distFromCenter = Math.abs((y - (bandTop + bandH / 2)) / (bandH / 2));
    const baseAlpha = (1 - distFromCenter) * 0.32;
    const x = (i * 53 + (i % 3) * 7) % (PIXEL_W + 60) - 30;
    const w = 14 + ((i * 11) % 60);
    const alpha = baseAlpha * (0.4 + ((i * 7) % 100) / 150);
    if (alpha < 0.03) continue;
    ctx.fillStyle = `rgba(${fr},${fg},${fb},${alpha.toFixed(2)})`;
    ctx.fillRect(x, y, w, 1);
  }
}
