import type { TimeOfDay } from "./daylight";
import { PIXEL_W, ZONE } from "./palette";
import { across } from "./places";

/** Whatever drifts on the open water, swims in it or flies over it. */
export function drawSeaLife(ctx: CanvasRenderingContext2D, frame: number, tod: TimeOfDay) {
  drawSeagulls(ctx, frame);
  drawBuoys(ctx, frame);
  drawDebris(ctx, frame);
  drawJellyfish(ctx, frame, tod);
  drawFishJumps(ctx, frame);
  drawDolphinPod(ctx, frame);
}

function drawBuoys(ctx: CanvasRenderingContext2D, frame: number) {
  const buoys = [
    { x: 24, y: ZONE.waterTop + 18, color: "#ff4060" },
    { x: PIXEL_W - 60, y: ZONE.waterTop + 22, color: "#35b36a" },
    { x: across(320), y: ZONE.waterTop + 90, color: "#ffde3c" }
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

function drawDebris(ctx: CanvasRenderingContext2D, frame: number) {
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

function drawJellyfish(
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

function drawFishJumps(ctx: CanvasRenderingContext2D, frame: number) {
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

function drawDolphinPod(ctx: CanvasRenderingContext2D, frame: number) {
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

function drawSeagulls(ctx: CanvasRenderingContext2D, frame: number) {
  ctx.fillStyle = "#ffffff";
  for (let i = 0; i < 5; i++) {
    const baseX = 80 + i * 90;
    const baseY = 50 + (i * 23) % 40;
    const x = Math.floor((baseX + frame * (0.4 + (i % 3) * 0.1)) % PIXEL_W);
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
