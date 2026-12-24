import type { ThemeKind } from "../types";
import { darken } from "./colors";
import type { SkyPalette, TimeOfDay } from "./daylight";
import { addScenicHit } from "./hits";
import { PALETTE, PIXEL_W, ZONE } from "./palette";
import type { Building } from "./skyline";

/** Lamp posts, or palms in the Caribbean. */
const LAMP_POSTS = [40, 130, 220, 310, 400, 490, 540];

/** The seawall with its arches, the steps down to it and the lamps on it. */
export function drawQuay(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number,
  sky: SkyPalette,
  tod: TimeOfDay,
  theme: ThemeKind
) {
  drawSeawall(ctx);
  drawArchesInSeawall(ctx, sky);
  drawStoneSteps(ctx, front);
  if (theme === "caribbean") drawPalmTrees(ctx, frame);
  else drawLampPosts(ctx, tod, frame);
}

function drawSeawall(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = PALETTE.seawallStone;
  ctx.fillRect(0, ZONE.seawallTop, PIXEL_W, ZONE.seawallHeight);
  // Top capstone
  ctx.fillStyle = PALETTE.seawallTop;
  ctx.fillRect(0, ZONE.seawallTop, PIXEL_W, 2);
  // Mortar lines for stone texture
  ctx.fillStyle = PALETTE.seawallMortar;
  for (let y = ZONE.seawallTop + 4; y < ZONE.seawallTop + ZONE.seawallHeight; y += 4) {
    for (let x = ((y / 4) | 0) % 8; x < PIXEL_W; x += 8) {
      ctx.fillRect(x, y, 1, 1);
    }
  }
  // Shadow strip below
  ctx.fillStyle = PALETTE.seawallShadow;
  ctx.fillRect(0, ZONE.seawallTop + ZONE.seawallHeight, PIXEL_W, 1);
}

function drawArchesInSeawall(ctx: CanvasRenderingContext2D, sky: SkyPalette) {
  // Stone arches every 90px-ish, opening into dark water underneath.
  const positions = [50, 160, 280, 410, 530];
  for (const x of positions) {
    const archW = 12;
    const archH = 8;
    const yBase = ZONE.seawallTop + ZONE.seawallHeight - 1;
    // Cut arch: fill with dark water peek
    ctx.fillStyle = darken(sky.waterDeep, 0.4);
    // Arch interior: rounded top
    for (let dy = 0; dy < archH; dy++) {
      const t = 1 - dy / archH;
      const span = Math.floor(archW * (1 - Math.cos(t * Math.PI / 2)));
      const w = Math.max(2, archW - span);
      ctx.fillRect(x - Math.floor(w / 2), yBase - dy, w, 1);
    }
    // Arch keystone (lighter stone)
    ctx.fillStyle = PALETTE.seawallTop;
    ctx.fillRect(x - 1, yBase - archH, 2, 1);
    // Side stones outlining
    ctx.fillStyle = PALETTE.seawallMortar;
    ctx.fillRect(x - Math.floor(archW / 2) - 1, yBase - archH + 1, 1, archH);
    ctx.fillRect(x + Math.floor(archW / 2), yBase - archH + 1, 1, archH);
  }
}

function drawStoneSteps(ctx: CanvasRenderingContext2D, front: Building[]) {
  // Between every other pair of buildings, draw stone steps descending to seawall.
  const stepColor = "#7a6a5a";
  const stepShadow = "#3a2c1c";
  for (let i = 1; i < front.length; i += 3) {
    const b1 = front[i - 1];
    const b2 = front[i];
    const gx = Math.floor((b1.x + b1.width + b2.x) / 2) - 4;
    // Don't render if buildings already touch / overlap
    if (Math.abs(b1.x + b1.width - b2.x) > 6) continue;
    const baseY = ZONE.seawallTop;
    // 3 steps descending into seawall
    for (let s = 0; s < 3; s++) {
      const sw = 8 + s * 2;
      const sx = gx - s;
      const sy = baseY - 4 + s;
      ctx.fillStyle = stepColor;
      ctx.fillRect(sx, sy, sw, 1);
      ctx.fillStyle = stepShadow;
      ctx.fillRect(sx, sy + 1, sw, 1);
    }
  }
}

function drawLampPosts(ctx: CanvasRenderingContext2D, tod: TimeOfDay, frame: number) {
  const lit = tod === "night" || tod === "dusk" || tod === "dawn";
  for (const x of LAMP_POSTS) {
    const baseY = ZONE.seawallTop;
    // Post
    ctx.fillStyle = "#1a1410";
    ctx.fillRect(x, baseY - 12, 1, 12);
    // Crossbar
    ctx.fillRect(x - 1, baseY - 13, 3, 1);
    // Lamp body
    ctx.fillStyle = lit ? "#ffde3c" : "#3a3028";
    ctx.fillRect(x - 1, baseY - 16, 3, 3);
    ctx.fillStyle = "#1a1410";
    ctx.fillRect(x - 1, baseY - 17, 3, 1);
    if (lit) {
      // Glow halo
      const flick = ((frame + x) % 60) < 50 ? 1 : 0.7;
      ctx.fillStyle = `rgba(255,222,60,${(0.18 * flick).toFixed(2)})`;
      for (let r = 8; r > 1; r--) {
        ctx.fillRect(x - r, baseY - 15 - r, r * 2 + 1, 1);
      }
      // Bright center
      ctx.fillStyle = "rgba(255,255,200,0.9)";
      ctx.fillRect(x, baseY - 15, 1, 1);
    }
  }
}

function drawPalmTrees(ctx: CanvasRenderingContext2D, frame: number) {
  for (const x of LAMP_POSTS) {
    const baseY = ZONE.seawallTop;
    const sway = Math.sin((frame + x) * 0.02) * 1;
    // Trunk
    ctx.fillStyle = "#5a3a1c";
    ctx.fillRect(x, baseY - 18, 2, 18);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(x, baseY - 16, 1, 2);
    ctx.fillRect(x, baseY - 10, 1, 2);
    ctx.fillRect(x, baseY - 4, 1, 2);
    // Fronds (5 drooping leaves)
    ctx.fillStyle = "#5fa371";
    const tx = x + 1 + Math.round(sway);
    const ty = baseY - 18;
    // top fronds
    ctx.fillRect(tx - 5, ty - 1, 4, 1);
    ctx.fillRect(tx - 6, ty, 2, 1);
    ctx.fillRect(tx + 1, ty - 1, 4, 1);
    ctx.fillRect(tx + 5, ty, 2, 1);
    ctx.fillRect(tx - 3, ty - 3, 6, 1);
    ctx.fillRect(tx, ty - 4, 1, 1);
    // Brighter highlights
    ctx.fillStyle = "#86c7ff";
    ctx.fillRect(tx - 1, ty - 4, 3, 1);
    // Coconuts
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(tx - 1, ty + 1, 1, 1);
    ctx.fillRect(tx + 2, ty + 1, 1, 1);
  }
}

export function drawFlags(ctx: CanvasRenderingContext2D, frame: number) {
  // Kurdish flag pole behind buildings
  drawPoleFlag(ctx, frame, 200, [
    { color: "#e25c66", h: 2 },
    { color: "#f0f0f0", h: 3 },
    { color: "#5fa371", h: 2 }
  ], "kurd");
  // Bulgarian flag pole, also behind buildings, different position
  drawPoleFlag(ctx, frame + 47, 380, [
    { color: "#f0f0f0", h: 2 },
    { color: "#5fa371", h: 3 },
    { color: "#e25c66", h: 2 }
  ], "bg");
}

function drawPoleFlag(
  ctx: CanvasRenderingContext2D,
  frame: number,
  px: number,
  stripes: { color: string; h: number }[],
  kind: "kurd" | "bg"
) {
  const baseY = ZONE.seawallTop - 2;
  const topY = baseY - 60;
  // Pole
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(px, topY, 1, baseY - topY);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(px, topY - 1, 1, 1);
  // Flag
  const flap = Math.sin(frame * 0.1) * 0.5 + 0.5;
  const fw = 10 + Math.round(flap * 2);
  const fx = px + 1;
  let fy = topY;
  for (const stripe of stripes) {
    ctx.fillStyle = stripe.color;
    ctx.fillRect(fx, fy, fw, stripe.h);
    fy += stripe.h;
  }
  // Kurdish: sun in middle stripe
  if (kind === "kurd") {
    const sx = fx + Math.floor(fw / 2) - 1;
    const sy = topY + 3;
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(sx, sy - 1, 2, 1);
    ctx.fillRect(sx - 1, sy, 4, 1);
    ctx.fillRect(sx, sy + 1, 2, 1);
  }
}

export function drawJukebox(ctx: CanvasRenderingContext2D, frame: number, musicOn: boolean, seen: boolean) {
  const x = 90;
  const baseY = ZONE.seawallTop;
  // Body
  ctx.fillStyle = "#5a3a1c";
  ctx.fillRect(x - 3, baseY - 8, 8, 8);
  // Top dome
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x - 3, baseY - 11, 8, 3);
  ctx.fillRect(x - 2, baseY - 12, 6, 1);
  // Glass display
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(x - 2, baseY - 10, 6, 2);
  if (musicOn) {
    const bars = ["#e25c66", "#ffde3c", "#39ff14", "#00f5ff", "#b464ff", "#ff8c28"];
    for (let i = 0; i < 6; i++) {
      const h = 1 + Math.floor(Math.abs(Math.sin(frame * 0.2 + i)) * 2);
      ctx.fillStyle = bars[i];
      ctx.fillRect(x - 2 + i, baseY - 9 + (2 - h), 1, h);
    }
  } else {
    // Dim flat bars when off
    ctx.fillStyle = "#3a3030";
    ctx.fillRect(x - 2, baseY - 9, 6, 1);
  }
  // Speaker grille
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(x - 2, baseY - 6, 6, 1);
  ctx.fillRect(x - 2, baseY - 4, 6, 1);
  ctx.fillRect(x - 2, baseY - 2, 6, 1);
  // Note glyph
  ctx.fillStyle = musicOn ? "#ffde3c" : "#5a4a2a";
  ctx.fillRect(x + 1, baseY - 7, 1, 3);
  ctx.fillRect(x + 1, baseY - 4, 2, 1);
  // First-time only tiny pulsing note above jukebox to hint at clickability
  if (!musicOn && !seen) {
    const bob = Math.floor(frame / 20) % 2;
    const py = baseY - 15 - bob;
    const px = x;
    const pulse = (frame / 12) % 2 < 1;
    ctx.fillStyle = pulse ? "#ffde3c" : "#a37a2e";
    ctx.fillRect(px, py, 1, 3);
    ctx.fillRect(px, py + 3, 2, 1);
  }
  addScenicHit({
    key: "jukebox",
    x: x - 4,
    y: baseY - 13,
    w: 10,
    h: 14,
    lines: [musicOn ? "click to stop music" : "click to play music"]
  });
}
