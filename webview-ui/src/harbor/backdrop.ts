import type { ThemeKind } from "../types";
import { mixColor, parseColor } from "./colors";
import type { SkyPalette } from "./daylight";
import { drawDistantSkyline } from "./distantTown";
import { PIXEL_W, ZONE } from "./palette";

/** The view behind the town. It changes only with the light and the theme. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, sky: SkyPalette, theme: ThemeKind) {
  const grad = ctx.createLinearGradient(0, 0, 0, ZONE.skyHeight);
  grad.addColorStop(0, sky.skyHigh);
  grad.addColorStop(1, sky.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PIXEL_W, ZONE.skyHeight);
  drawSun(ctx, sky);
  drawHills(ctx, sky);
  drawAtmosphericFog(ctx, sky);
  drawDistantSkyline(ctx, theme);
}

function drawSun(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  const cx = sky.sunX;
  const cy = sky.sunY;
  // Only render glow if visible above horizon
  if (cy < 140) {
    for (let r = 22; r > 14; r--) {
      ctx.globalAlpha = 0.06;
      ctx.fillStyle = sky.sunGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = sky.sunColor;
    for (let yy = -12; yy <= 12; yy++) {
      const span = Math.floor(Math.sqrt(144 - yy * yy));
      ctx.fillRect(cx - span, cy + yy, span * 2, 1);
    }
  } else {
    // Moon: crescent w/ craters at upper sky
    const mx = sky.sunX;
    const my = 60;
    // Halo
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = "#dcdcff";
    ctx.beginPath();
    ctx.arc(mx, my, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Body
    ctx.fillStyle = "#f4f4ff";
    for (let yy = -9; yy <= 9; yy++) {
      const span = Math.floor(Math.sqrt(81 - yy * yy));
      ctx.fillRect(mx - span, my + yy, span * 2, 1);
    }
    // Shadow side (crescent effect)
    ctx.fillStyle = sky.skyHigh;
    for (let yy = -8; yy <= 8; yy++) {
      const span = Math.floor(Math.sqrt(64 - yy * yy));
      ctx.fillRect(mx - span - 3, my + yy, span * 2, 1);
    }
    // Craters
    ctx.fillStyle = "#c8c8e0";
    ctx.fillRect(mx + 2, my - 2, 2, 2);
    ctx.fillRect(mx + 4, my + 2, 1, 1);
    ctx.fillRect(mx - 1, my + 4, 2, 1);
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
  ctx.beginPath();
  ctx.moveTo(0, ZONE.skyHeight + 20);
  for (let x = 0; x <= PIXEL_W; x += 2) {
    const y =
      baseY -
      Math.sin(x * freq + phase) * amp * 0.6 -
      Math.sin(x * freq * 2.7 + phase * 0.5) * amp * 0.3 -
      Math.sin(x * freq * 5.1 + phase) * amp * 0.1;
    ctx.lineTo(x, Math.round(y));
  }
  ctx.lineTo(PIXEL_W, ZONE.skyHeight + 20);
  ctx.closePath();
  ctx.fill();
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
