import { paintBands } from "./backdrop";
import { mixColor, parseColor } from "./colors";
import type { SkyPalette } from "./daylight";
import { PIXEL_H, PIXEL_W, SKY_TOP, ZONE } from "./palette";

/** The colour of the water, from the quay down to the front, without anything that moves. */
export function paintWater(ctx: CanvasRenderingContext2D, { waterShallow, waterMid, waterDeep }: SkyPalette) {
  paintBands(ctx, ZONE.waterTop, PIXEL_H - ZONE.waterTop, 6, (t) =>
    t < 0.4 ? mixColor(waterShallow, waterMid, t / 0.4) : mixColor(waterMid, waterDeep, (t - 0.4) / 0.6));
}

/** A path of light below the sun or the moon, in the colour of either, in short strokes that come and go. */
function drawGlintLane(ctx: CanvasRenderingContext2D, sky: SkyPalette, frame: number) {
  if (sky.overcast >= 0.5) return;
  // Once the sun has set, a crescent stands above it.
  const moon = sky.sunY > 140;
  const depth = PIXEL_H - ZONE.waterTop;
  const [color, wide] = moon ? ["220,228,255", 0.2] : [parseColor(sky.sunColor).join(","), 0.42];
  for (let dy = 2; dy < depth; dy += 3) {
    const strength = (1 - dy / depth) * (moon ? 0.4 : 0.55) * Math.max(0.5, sky.ambient);
    const reach = 5 + dy * wide;
    for (let i = 0; i < 2 + dy / 34; i++) {
      const phase = (dy * 37 + i * 61 + Math.floor(frame / 9) * 13) % 100 / 100;
      const w = 2 + (dy * 7 + i * 5) % 6;
      ctx.fillStyle = `rgba(${color},${(strength * (0.4 + 0.6 * phase)).toFixed(2)})`;
      ctx.fillRect(Math.round(sky.sunX + (phase * 2 - 1) * reach - w / 2), ZONE.waterTop + dy, w, 1);
    }
  }
}

export function drawMoonShimmer(
  ctx: CanvasRenderingContext2D,
  sky: SkyPalette,
  frame: number
) {
  if (sky.sunY < 140 || sky.overcast >= 0.5) return; // sun visible -> skip
  const cx = sky.sunX;
  for (let i = 0; i < 14; i++) {
    const x = cx + Math.sin((frame + i * 30) * 0.04) * 18;
    const y = ZONE.waterTop + 6 + (i * 7) % 90;
    if ((frame + i * 11) % 80 < 30) {
      ctx.fillStyle = "rgba(230,235,250,0.7)";
      ctx.fillRect(Math.floor(x), y, 1, 1);
    }
  }
}

/** How many rows of the quay and the town the water shows. Further out it belongs to the vessels. */
const MIRROR_H = 34;

function drawMirror(ctx: CanvasRenderingContext2D, frame: number) {
  for (let d = 0; d < MIRROR_H; d++) {
    ctx.globalAlpha = 0.5 * (1 - d / MIRROR_H) ** 1.4;
    const sway = Math.round(Math.sin((d + frame * 0.2) * 0.3) * (0.5 + d / 16));
    ctx.drawImage(ctx.canvas, 0, ZONE.waterTop - 1 - d - SKY_TOP, PIXEL_W, 1, sway, ZONE.waterTop + d, PIXEL_W, 1);
  }
  ctx.globalAlpha = 1;
}

/** Everything about the water that moves: what it mirrors, light, ripples and the foam at the foot of the quay. */
export function drawWaterLife(ctx: CanvasRenderingContext2D, frame: number, sky: SkyPalette) {
  const waterH = PIXEL_H - ZONE.waterTop;
  drawMirror(ctx, frame);
  drawGlintLane(ctx, sky, frame);

  // A few short ripples, close together near the quay and longer further out
  const ripple = mixColor(sky.waterShallow, "#ffffff", 0.3);
  ctx.fillStyle = ripple;
  for (let i = 0; i < PIXEL_W / 14; i++) {
    const depth = ((i * 29) % 97) / 97;
    const y = ZONE.waterTop + 5 + Math.floor(depth * (waterH - 8));
    const x = Math.floor((i * 83 + frame * (0.1 + depth * 0.15)) % (PIXEL_W + 20)) - 10;
    const w = 3 + Math.floor(depth * 6) + (i % 3);
    ctx.globalAlpha = 0.34 - depth * 0.12;
    ctx.fillRect(x, y, w, 1);
    ctx.fillRect(x + 2, y + 1, Math.max(1, w - 5), 1);
  }
  ctx.globalAlpha = 1;

  // Smooth foam line right at seawall base (continuous, soft), fainter in the dark
  const bright = 0.3 + 0.7 * sky.ambient;
  for (let x = 0; x < PIXEL_W; x++) {
    const fw = Math.sin(x * 0.18 + frame * 0.1) * 0.5 + 0.5;
    if (fw > 0.55) {
      ctx.fillStyle = `rgba(255,255,255,${(0.6 * fw * bright).toFixed(2)})`;
      ctx.fillRect(x, ZONE.waterTop, 1, 1);
    }
    if (fw > 0.85 && (x + frame) % 11 === 0) {
      ctx.fillStyle = `rgba(255,255,255,${(0.5 * bright).toFixed(2)})`;
      ctx.fillRect(x, ZONE.waterTop - 1, 1, 1);
    }
  }

  // Seawall froth: heavier, splashing.
  for (let x = 0; x < PIXEL_W; x++) {
    const ph = (x + frame * 0.6) * 0.18;
    const splash = Math.sin(ph) * Math.sin(ph * 0.5);
    const intensity = splash > 0.4 ? 1 : splash > 0 ? 0.5 : 0;
    if (intensity === 0) continue;
    ctx.fillStyle = `rgba(255,255,255,${(0.55 * intensity * bright).toFixed(2)})`;
    ctx.fillRect(x, ZONE.waterTop, 1, 1);
    // Occasional splash droplets up onto seawall
    if (intensity === 1 && (x + frame) % 7 === 0) {
      ctx.fillRect(x, ZONE.waterTop - 1, 1, 1);
    }
  }
}
