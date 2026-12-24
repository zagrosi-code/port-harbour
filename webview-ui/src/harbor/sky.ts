import type { ThemeKind } from "../types";
import {
  THEMES,
  darken,
  desat,
  mixColor,
  PALETTE,
  parseColor,
  PIXEL_H,
  PIXEL_W,
  type SkyPalette,
  type TimeOfDay,
  ZONE
} from "./palette";

/** The view behind the town. It moves only with the hour, so it is painted once. */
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

function drawDistantSkyline(ctx: CanvasRenderingContext2D, theme: ThemeKind) {
  // Four layers. stripH = gap-to-layer-above so each layer's flat baseline
  // bridges to the next, no sky-bleed, no giant flat plate.
  drawSkylineLayer(ctx, theme, {
    baseY: 150, minH: 10, maxH: 22, minW: 6, maxW: 14,
    desatAmt: 0.7, roofAmt: 0.6, roofChance: 0.5,
    seed: 2027, towerChance: 0.04, stripH: 6
  });
  drawSkylineLayer(ctx, theme, {
    baseY: 172, minH: 16, maxH: 32, minW: 9, maxW: 18,
    desatAmt: 0.5, roofAmt: 0.42, roofChance: 0.7,
    seed: 5101, towerChance: 0.05, stripH: 24
  });
  drawSkylineLayer(ctx, theme, {
    baseY: 198, minH: 24, maxH: 46, minW: 12, maxW: 24,
    desatAmt: 0.3, roofAmt: 0.24, roofChance: 0.85,
    seed: 9103, towerChance: 0.06, stripH: 28
  });
  drawSkylineLayer(ctx, theme, {
    baseY: 222, minH: 38, maxH: 68, minW: 16, maxW: 30,
    desatAmt: 0.15, roofAmt: 0.1, roofChance: 0.95,
    seed: 13507, towerChance: 0.05, stripH: 26
  });
}

interface SkylineLayer {
  baseY: number;
  minH: number;
  maxH: number;
  minW: number;
  maxW: number;
  desatAmt: number;
  roofAmt: number;
  roofChance: number;
  seed: number;
  towerChance: number;
  stripH: number;
}

function drawSkylineLayer(ctx: CanvasRenderingContext2D, theme: ThemeKind, L: SkylineLayer) {
  const palette = THEMES[theme];
  // Solid baseline strip sized to bridge gap between this layer and the one
  // above. Tuned per layer (see SKYLINE_LAYERS).
  const baselineColor = desat(palette.wallPalette[2], L.desatAmt);
  ctx.fillStyle = baselineColor;
  ctx.fillRect(0, L.baseY - L.stripH, PIXEL_W, L.stripH);

  let x = -4;
  let s = L.seed;
  while (x < PIXEL_W + 4) {
    s = (s * 9301 + 49297) % 233280;
    const r = s / 233280;
    const w = L.minW + Math.floor(r * (L.maxW - L.minW + 1));
    const hVar = (s >> 3) % (L.maxH - L.minH + 1);
    const h = L.minH + hVar;
    const wallIdx = (s >> 1) % palette.wallPalette.length;
    const wall = desat(palette.wallPalette[wallIdx], L.desatAmt);
    const top = L.baseY - h;
    // Body
    ctx.fillStyle = wall;
    ctx.fillRect(x, top, w, h);
    // Side shading
    ctx.fillStyle = darken(wall, 0.06);
    ctx.fillRect(x, top, 1, h);
    // Roof variation: peaked / flat / hipped
    const roofPick = (s >> 5) % 3;
    const roofColor = desat(palette.roof, L.roofAmt);
    if ((s >> 4) % 100 < L.roofChance * 100) {
      ctx.fillStyle = roofColor;
      if (roofPick === 0 && w >= 10) {
        // peaked
        const peakH = Math.min(6, Math.floor(w / 3));
        const cx = x + Math.floor(w / 2);
        for (let dy = 1; dy <= peakH; dy++) {
          const span = w - dy * 2;
          if (span <= 0) break;
          ctx.fillRect(cx - Math.floor(span / 2), top - dy, span, 1);
        }
        ctx.fillRect(x - 1, top, w + 2, 1);
      } else if (roofPick === 1) {
        // flat with cornice
        ctx.fillRect(x - 1, top - 1, w + 2, 2);
      } else {
        // hipped
        const peakH = 3;
        for (let dy = 1; dy <= peakH; dy++) {
          const span = w - dy * 2;
          if (span <= 0) break;
          ctx.fillRect(x + dy, top - dy, span, 1);
        }
        ctx.fillRect(x - 1, top, w + 2, 1);
      }
    }
    // Tiny window dots
    const winRows = Math.max(1, Math.floor(h / 7));
    const winCols = Math.max(1, Math.floor(w / 4));
    for (let wr = 0; wr < winRows; wr++) {
      for (let wc = 0; wc < winCols; wc++) {
        if ((wr * 7 + wc * 3 + (s >> 7)) % 3 !== 0) continue;
        const wx = x + 1 + wc * 4;
        const wy = top + 2 + wr * 7;
        if (wx + 1 >= x + w - 1) continue;
        if (wy + 1 >= L.baseY) continue;
        ctx.fillStyle = darken(wall, 0.3);
        ctx.fillRect(wx, wy, 1, 1);
      }
    }
    // Occasional tower (church spire) in middle/back layers
    if (r < L.towerChance && h > 18) {
      const tw = 4;
      const tx = x + Math.floor(w / 2) - 2;
      const tHeight = 12;
      ctx.fillStyle = desat(PALETTE.towerWall, L.desatAmt);
      ctx.fillRect(tx, top - tHeight, tw, tHeight);
      ctx.fillStyle = desat(PALETTE.towerRoof, L.roofAmt);
      ctx.fillRect(tx - 1, top - tHeight - 2, tw + 2, 2);
      ctx.fillRect(tx, top - tHeight - 4, tw, 2);
      ctx.fillStyle = "rgba(36,26,16,0.8)";
      ctx.fillRect(tx + 1, top - tHeight - 7, 2, 3);
    }
    x += w - 2;
  }
}

export function drawStarsOverlay(ctx: CanvasRenderingContext2D, frame: number, sky: SkyPalette) {
  if (sky.starsAlpha < 0.02) return;
  // Only above hill line (y < 85) so stars never paint on mountains.
  for (let i = 0; i < 60; i++) {
    const x = (i * 47) % PIXEL_W;
    const y = (i * 17) % 80;
    const tw = ((frame + i * 9) % 90) / 90;
    if (tw < 0.5) continue;
    ctx.fillStyle = `rgba(255,255,230,${sky.starsAlpha.toFixed(2)})`;
    ctx.fillRect(x, y, 1, 1);
  }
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

export function drawClouds(ctx: CanvasRenderingContext2D, frame: number, sky: SkyPalette) {
  // Tint clouds darker at night
  const tint = sky.cloudTint;
  const t = frame * 0.15;
  const clouds = [
    { x: 30, y: 26, w: 50, puffs: 4 },
    { x: 180, y: 18, w: 38, puffs: 3 },
    { x: 310, y: 34, w: 60, puffs: 5 },
    { x: 470, y: 22, w: 44, puffs: 4 },
    { x: 580, y: 14, w: 30, puffs: 3 }
  ];
  for (const c of clouds) {
    const dx = ((c.x + t) % (PIXEL_W + 120)) - 60;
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

export function drawWeather(
  ctx: CanvasRenderingContext2D,
  frame: number,
  w: import("../types").WeatherKind,
  sky: SkyPalette
) {
  if (w === "clear") return;
  if (w === "rain" || w === "storm") {
    // Diagonal rain streaks (count tuned for perf)
    const density = w === "storm" ? 120 : 60;
    ctx.fillStyle = "rgba(180,200,220,0.55)";
    for (let i = 0; i < density; i++) {
      const x = (i * 37 + frame * 6) % PIXEL_W;
      const y = (i * 19 + frame * 14) % PIXEL_H;
      ctx.fillRect(x, y, 1, 3);
    }
    // Ripple rings on water
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const rx = (i * 73 + frame * 11) % PIXEL_W;
      const ry = ZONE.waterTop + 12 + (i * 17) % 60;
      const r = ((frame + i * 9) % 32) / 4;
      if (r < 1) continue;
      ctx.beginPath();
      ctx.ellipse(rx, ry, r, r * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (w === "storm") {
      // Random lightning flash
      if ((frame % 240) < 4) {
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillRect(0, 0, PIXEL_W, PIXEL_H);
        // Bolt
        ctx.fillStyle = "rgba(255,255,200,0.95)";
        const bx = 100 + ((frame * 13) % 400);
        let y = 0;
        let x = bx;
        for (let k = 0; k < 18; k++) {
          ctx.fillRect(x, y, 2, 6);
          y += 6;
          x += ((k % 2) === 0 ? -3 : 3);
        }
      }
    }
  }
  if (w === "fog") {
    // Volumetric mist: many drifting horizontal wisps at varied y/alpha/speed.
    const baseColor = mixColor(sky.skyLow, "#ffffff", 0.7);
    const [fr, fg, fb] = parseColor(baseColor);
    // Two drifting density layers (was 3)
    for (let layer = 0; layer < 2; layer++) {
      const speed = 0.15 + layer * 0.18;
      for (let i = 0; i < 60; i++) {
        const baseY = 70 + ((i * 13 + layer * 37) % (PIXEL_H - 80));
        const len = 40 + ((i * 11 + layer * 7) % 140);
        const x = ((i * 53 + frame * speed) % (PIXEL_W + 160)) - 80;
        const alphaCore = 0.04 + ((i * 3 + layer * 5) % 6) * 0.012;
        // Soft falloff: thicker middle, thin ends
        ctx.fillStyle = `rgba(${fr},${fg},${fb},${alphaCore.toFixed(2)})`;
        ctx.fillRect(x, baseY, len, 1);
        ctx.fillStyle = `rgba(${fr},${fg},${fb},${(alphaCore * 0.6).toFixed(2)})`;
        ctx.fillRect(x, baseY + 1, len, 1);
      }
    }
    // Light vignette tying the layers together
    ctx.fillStyle = `rgba(${fr},${fg},${fb},0.08)`;
    ctx.fillRect(0, 70, PIXEL_W, PIXEL_H - 70);
  }
  // Suppress unused warning
  void sky;
}

export function drawNightSky(ctx: CanvasRenderingContext2D, frame: number, tod: TimeOfDay) {
  drawShootingStars(ctx, frame, tod);
  drawAurora(ctx, frame, tod);
}

function drawShootingStars(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night" && tod !== "dusk") return;
  // Single shooting star every ~12 seconds (at 60fps = 720 frames).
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
  for (let x = 0; x < PIXEL_W; x++) {
    const wave = Math.sin(x * 0.02 + frame * 0.012) * 3
               + Math.sin(x * 0.05 + frame * 0.018) * 1.5;
    const baseY = 14 + wave;
    // Thin band, soft fade
    for (let dy = 0; dy < 12; dy++) {
      const a = (1 - dy / 12) * 0.08;
      const green = (1 - dy / 12);
      const r = Math.floor(80 + green * 60);
      const g = Math.floor(200 * green + 80);
      const b = Math.floor(120 + (1 - green) * 100);
      ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
      ctx.fillRect(x, Math.floor(baseY + dy), 1, 1);
    }
  }
}
