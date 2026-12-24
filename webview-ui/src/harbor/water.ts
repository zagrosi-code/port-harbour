import { parseColor } from "./colors";
import type { SkyPalette } from "./daylight";
import { PIXEL_H, PIXEL_W, ZONE } from "./palette";

function drawSunGlintLane(
  ctx: CanvasRenderingContext2D,
  sky: SkyPalette,
  frame: number,
  waterH: number
) {
  // Only show glint while sun is in upper sky (day/golden hour).
  // Below ~140 the sun has "set" → use a softer moon glint instead.
  const sunBelowHorizon = sky.sunY > 140;
  const baseX = sky.sunX;
  const top = ZONE.waterTop;
  if (sunBelowHorizon) {
    // Silvery moon glint, narrower and bluer.
    for (let dy = 0; dy < waterH; dy++) {
      const dist = dy / waterH;
      const w = 3 + dy * 0.18;
      const alpha = (1 - dist) * 0.22 * sky.ambient;
      if (alpha < 0.04) continue;
      if ((dy + (frame >> 1)) % 4 === 2) continue;
      const wob = Math.sin((dy + frame * 0.15) * 0.35) * 1.2;
      ctx.fillStyle = `rgba(220,228,255,${alpha.toFixed(2)})`;
      ctx.fillRect(Math.floor(baseX - w / 2 + wob), top + dy, Math.ceil(w), 1);
    }
    return;
  }
  // Daytime sun glint cone.
  const widthBase = 6;
  for (let dy = 0; dy < waterH; dy++) {
    const dist = dy / waterH;
    const w = widthBase + dy * 0.5;
    const alpha = (1 - dist) * 0.28 * sky.ambient;
    if (alpha < 0.04) continue;
    if ((dy + (frame >> 1)) % 3 === 2) continue;
    const wob = Math.sin((dy + frame * 0.2) * 0.4) * 2;
    ctx.fillStyle = `rgba(255,239,200,${alpha.toFixed(2)})`;
    ctx.fillRect(Math.floor(baseX - w / 2 + wob), top + dy, Math.ceil(w), 1);
  }
}

export function drawMoonShimmer(
  ctx: CanvasRenderingContext2D,
  sky: SkyPalette,
  frame: number
) {
  // Already handled in drawSunGlintLane via moon-mode. Add subtle silver lane below moon.
  if (sky.sunY < 140) return; // sun visible -> skip
  const cx = sky.sunX;
  // Already done in drawSunGlintLane; this adds extra shimmer dots scattered.
  for (let i = 0; i < 14; i++) {
    const x = cx + Math.sin((frame + i * 30) * 0.04) * 18;
    const y = ZONE.waterTop + 6 + (i * 7) % 90;
    if ((frame + i * 11) % 80 < 30) {
      ctx.fillStyle = "rgba(230,235,250,0.7)";
      ctx.fillRect(Math.floor(x), y, 1, 1);
    }
  }
}

function drawRealisticReflection(
  ctx: CanvasRenderingContext2D,
  sky: SkyPalette,
  frame: number
) {
  const canvas = ctx.canvas;
  const cssScaleY = canvas.height / PIXEL_H;
  // Mirror line = water surface (ZONE.waterTop). Source rows above mirror,
  // destination rows below, 1:1 vertical flip.
  const mirrorY = ZONE.waterTop;
  const waterH = PIXEL_H - mirrorY;
  for (let d = 0; d < waterH; d++) {
    const srcYpixel = mirrorY - 1 - d;
    if (srcYpixel < 0) break;
    const destYpixel = mirrorY + d;
    const srcYcanvas = Math.floor(srcYpixel * cssScaleY);
    const srcHcanvas = Math.max(1, Math.ceil(cssScaleY));
    // Horizontal wobble + scanline breaks for water surface ripples.
    const wob = Math.sin((d + frame * 0.25) * 0.22) * 1.4
              + Math.sin((d + frame * 0.18) * 0.55) * 0.6;
    const fade = Math.max(0.1, 0.8 - (d / waterH) * 0.55);
    // Skip every 9th row only (less aggressive cutting → readable reflections).
    if ((d + (frame >> 1)) % 10 === 9) continue;
    ctx.globalAlpha = fade;
    ctx.drawImage(
      canvas,
      0,
      srcYcanvas,
      canvas.width,
      srcHcanvas,
      Math.round(wob),
      destYpixel,
      PIXEL_W,
      1
    );
  }
  ctx.globalAlpha = 1;
  // Lighter water-color tint so reflections (esp plaques) remain visible.
  const [wr, wg, wb] = parseColor(sky.waterDeep);
  ctx.fillStyle = `rgba(${wr},${wg},${wb},0.18)`;
  ctx.fillRect(0, mirrorY, PIXEL_W, waterH);
}

export function drawWaterAndReflection(
  ctx: CanvasRenderingContext2D,
  frame: number,
  sky: SkyPalette
) {
  const waterBottom = PIXEL_H;
  const waterH = waterBottom - ZONE.waterTop;

  const grad = ctx.createLinearGradient(0, ZONE.waterTop, 0, waterBottom);
  grad.addColorStop(0, sky.waterShallow);
  grad.addColorStop(0.4, sky.waterMid);
  grad.addColorStop(1, sky.waterDeep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, ZONE.waterTop, PIXEL_W, waterH);

  // SUN GLINT LANE: vertical column of bright shimmer beneath the sun.
  drawSunGlintLane(ctx, sky, frame, waterH);

  // Realistic reflection: mirror the actual rendered canvas region into water.
  drawRealisticReflection(ctx, sky, frame);

  // Sparse short ripples scattered through the water column.
  // Each ripple = a 6-14px wide horizontal squiggle with a subtle highlight.
  const ripples = 70;
  for (let i = 0; i < ripples; i++) {
    // Deterministic per-i position, drifting over time.
    const baseX = (i * 47 + frame * 0.25 + (i % 7) * 11) % PIXEL_W;
    const baseY = ZONE.waterTop + 4 + ((i * 19) % (waterH - 8));
    // Skip if directly under reflected building density (purely aesthetic)
    const len = 4 + (i % 7);
    const tilt = ((i + frame / 30) | 0) % 2 === 0 ? 0 : 1;
    // Body
    const dist = (baseY - ZONE.waterTop) / waterH; // 0 near top, 1 deep
    const alpha = 0.35 - dist * 0.18;
    ctx.fillStyle = `rgba(220,236,243,${alpha.toFixed(2)})`;
    for (let dx = 0; dx < len; dx++) {
      const px = Math.floor(baseX + dx);
      if (px >= PIXEL_W) break;
      ctx.fillRect(px, baseY + (dx === Math.floor(len / 2) ? tilt : 0), 1, 1);
    }
    // Highlight pixel at center
    if (i % 4 === 0 && baseY < ZONE.waterTop + 30) {
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(Math.floor(baseX + len / 2), baseY - 1, 1, 1);
    }
  }

  // Smooth foam line right at seawall base (continuous, soft).
  for (let x = 0; x < PIXEL_W; x++) {
    const fw = Math.sin(x * 0.18 + frame * 0.1) * 0.5 + 0.5;
    if (fw > 0.55) {
      ctx.fillStyle = `rgba(255,255,255,${(0.6 * fw).toFixed(2)})`;
      ctx.fillRect(x, ZONE.waterTop, 1, 1);
    }
    if (fw > 0.85 && (x + frame) % 11 === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.fillRect(x, ZONE.waterTop - 1, 1, 1);
    }
  }

  // Seawall froth: heavier, splashing.
  for (let x = 0; x < PIXEL_W; x++) {
    const ph = (x + frame * 0.6) * 0.18;
    const splash = Math.sin(ph) * Math.sin(ph * 0.5);
    const intensity = splash > 0.4 ? 1 : splash > 0 ? 0.5 : 0;
    if (intensity === 0) continue;
    ctx.fillStyle = `rgba(255,255,255,${(0.55 * intensity).toFixed(2)})`;
    ctx.fillRect(x, ZONE.waterTop, 1, 1);
    // Occasional splash droplets up onto seawall
    if (intensity === 1 && (x + frame) % 7 === 0) {
      ctx.fillRect(x, ZONE.waterTop - 1, 1, 1);
    }
  }

  // Sun glints in deeper water
  for (let i = 0; i < 40; i++) {
    const baseX = (i * 71 + frame * 0.5) % PIXEL_W;
    const baseY = ZONE.waterTop + 14 + (i * 19) % (waterH - 14);
    const phase = (frame + i * 7) % 260;
    if (phase < 90) {
      ctx.fillStyle = "rgba(255,239,200,0.5)";
      ctx.fillRect(baseX, baseY, 2, 1);
    }
  }
}
