import { parseColor, PIXEL_H, PIXEL_W, type SkyPalette, type TimeOfDay, ZONE } from "./palette";
import { type Building } from "./skyline";
import { type DockerImage } from "../types";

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

// ============================================================================
// R6 ADDITIONS: wildlife, buoys, debris, palazzo shimmer, vignette, more easter eggs
// ============================================================================
export function drawBuoys(ctx: CanvasRenderingContext2D, frame: number) {
  const buoys = [
    { x: 24, y: ZONE.waterTop + 18, color: "#ff4060" },
    { x: PIXEL_W - 60, y: ZONE.waterTop + 22, color: "#39ff14" },
    { x: 320, y: ZONE.waterTop + 90, color: "#ffde3c" }
  ];
  for (const b of buoys) {
    const bob = Math.sin((frame + b.x) * 0.06) * 0.6;
    const y = b.y + bob;
    ctx.fillStyle = "#241a10";
    ctx.fillRect(b.x, Math.floor(y) + 2, 3, 2);
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x, Math.floor(y), 3, 2);
    const blink = (frame + b.x) % 60 < 30;
    if (blink) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillRect(b.x + 1, Math.floor(y) - 1, 1, 1);
    }
  }
}

export function drawDebris(ctx: CanvasRenderingContext2D, frame: number) {
  // Floating planks and kelp drifting slowly
  for (let i = 0; i < 6; i++) {
    const x = ((i * 113 + frame * 0.06) % (PIXEL_W + 30)) - 15;
    const y = ZONE.waterTop + 30 + (i * 23) % 80;
    if (i % 2 === 0) {
      // Plank
      ctx.fillStyle = "#5a3a1c";
      ctx.fillRect(Math.floor(x), y, 5, 1);
      ctx.fillStyle = "#3a2516";
      ctx.fillRect(Math.floor(x), y + 1, 5, 1);
    } else {
      // Kelp blob
      ctx.fillStyle = "#3a5a3a";
      ctx.fillRect(Math.floor(x), y, 2, 1);
      ctx.fillRect(Math.floor(x) + 1, y - 1, 1, 1);
    }
  }
}

export function drawJellyfish(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night" && tod !== "dusk") return;
  for (let i = 0; i < 4; i++) {
    const baseX = (i * 173 + frame * 0.15) % PIXEL_W;
    const y = ZONE.waterTop + 50 + (i * 19) % 50 + Math.sin(frame * 0.04 + i) * 3;
    const glowAlpha = 0.4 + Math.sin(frame * 0.08 + i) * 0.2;
    ctx.fillStyle = `rgba(180,100,255,${glowAlpha.toFixed(2)})`;
    ctx.fillRect(Math.floor(baseX), Math.floor(y), 4, 2);
    ctx.fillStyle = `rgba(180,100,255,${(glowAlpha * 0.5).toFixed(2)})`;
    ctx.fillRect(Math.floor(baseX), Math.floor(y) + 2, 1, 2);
    ctx.fillRect(Math.floor(baseX) + 2, Math.floor(y) + 2, 1, 2);
    ctx.fillRect(Math.floor(baseX) + 3, Math.floor(y) + 2, 1, 1);
  }
}

export function drawFishJumps(ctx: CanvasRenderingContext2D, frame: number) {
  // Occasional fish leaping out of water with a small splash.
  const cycle = 200;
  for (let i = 0; i < 3; i++) {
    const phase = (frame + i * 70) % cycle;
    if (phase > 30) continue;
    const x = ((i * 211 + Math.floor(frame / cycle) * 127) % (PIXEL_W - 40)) + 20;
    const t = phase / 30;
    const arc = Math.sin(t * Math.PI) * 8;
    const y = ZONE.waterTop + 30 - arc;
    ctx.fillStyle = "#c9d4cc";
    ctx.fillRect(Math.floor(x), Math.floor(y), 2, 1);
    ctx.fillRect(Math.floor(x) - 1, Math.floor(y) + 1, 1, 1);
    if (t > 0.8) {
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillRect(Math.floor(x), ZONE.waterTop + 30, 3, 1);
      ctx.fillRect(Math.floor(x) - 1, ZONE.waterTop + 31, 5, 1);
    }
  }
}

export function drawDolphinPod(ctx: CanvasRenderingContext2D, frame: number) {
  // Pod of 3 dolphins arc-jumping in sequence at intervals.
  const cycle = 800;
  const phase = frame % cycle;
  if (phase > 180) return;
  const baseX = ((Math.floor(frame / cycle) * 191) % (PIXEL_W - 100)) + 30;
  for (let i = 0; i < 3; i++) {
    const t = (phase - i * 30) / 120;
    if (t <= 0 || t >= 1) continue;
    const arc = Math.sin(t * Math.PI) * 10;
    const x = baseX + i * 18 + t * 14;
    const y = ZONE.waterTop + 40 - arc;
    ctx.fillStyle = "#3a4a6a";
    ctx.fillRect(Math.floor(x), Math.floor(y), 5, 2);
    ctx.fillRect(Math.floor(x) + 5, Math.floor(y) - 1, 1, 1);
    // Belly
    ctx.fillStyle = "#cfd4d4";
    ctx.fillRect(Math.floor(x) + 1, Math.floor(y) + 1, 3, 1);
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

export function drawRainPuddles(
  ctx: CanvasRenderingContext2D,
  weather: import("../types").WeatherKind,
  _frame: number
) {
  if (weather !== "rain" && weather !== "storm") return;
  // Puddles on seawall (dark wet patches with lamp reflections).
  const puddles = [60, 200, 360, 480];
  for (const x of puddles) {
    const y = ZONE.seawallTop + ZONE.seawallHeight - 2;
    ctx.fillStyle = "rgba(40,80,120,0.45)";
    ctx.fillRect(x, y, 12, 1);
    ctx.fillRect(x + 1, y - 1, 10, 1);
    ctx.fillStyle = "rgba(255,222,60,0.25)";
    ctx.fillRect(x + 5, y, 2, 1);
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
  front: Building[],
  frame: number,
  sky: SkyPalette,
  _tod: TimeOfDay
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

export function drawSeagulls(ctx: CanvasRenderingContext2D, frame: number) {
  ctx.fillStyle = "#ffffff";
  for (let i = 0; i < 5; i++) {
    const baseX = 80 + i * 90;
    const baseY = 50 + (i * 23) % 40;
    const x = (baseX + frame * (0.4 + (i % 3) * 0.1)) % PIXEL_W;
    const flap = Math.floor(frame / 8 + i) % 2;
    if (flap === 0) {
      ctx.fillRect(x, baseY, 1, 1);
      ctx.fillRect(x + 1, baseY - 1, 1, 1);
      ctx.fillRect(x + 2, baseY, 1, 1);
    } else {
      ctx.fillRect(x, baseY + 1, 1, 1);
      ctx.fillRect(x + 1, baseY, 1, 1);
      ctx.fillRect(x + 2, baseY + 1, 1, 1);
    }
  }
}

export function drawImagesOnHorizon(
  ctx: CanvasRenderingContext2D,
  images: DockerImage[],
  frame: number
) {
  // Far horizon ships: tiny silhouettes hugging the seawall edge for distance.
  // Limit to top 4 by size + render very small + slow drift.
  if (images.length === 0) return;
  const horizonY = ZONE.waterTop + 1;
  const top = images.slice(0, 4);
  for (let i = 0; i < top.length; i++) {
    const drift = ((frame * 0.08 + i * 160) % (PIXEL_W + 60)) - 30;
    const x = Math.floor(drift);
    if (x < -10 || x > PIXEL_W) continue;
    const size = imageSizeBucket(top[i].size_bytes);
    const w = 5 + size; // 5–9px wide max
    // Tiny dark silhouette
    ctx.fillStyle = "rgba(36,40,56,0.7)";
    ctx.fillRect(x, horizonY, w, 1);
    ctx.fillStyle = "rgba(36,40,56,0.55)";
    ctx.fillRect(x + Math.floor(w / 3), horizonY - 1, Math.max(2, Math.floor(w / 3)), 1);
  }
}

function imageSizeBucket(bytes: number): number {
  if (bytes <= 0) return 1;
  if (bytes < 50 * 1024 * 1024) return 1;
  if (bytes < 250 * 1024 * 1024) return 2;
  if (bytes < 1024 * 1024 * 1024) return 3;
  return 4;
}
