import type { ThemeKind } from "../types";
import { isDark, type TimeOfDay } from "./daylight";
import { PALETTE, PIXEL_W, ZONE } from "./palette";
import { fillDisc } from "./round";
import type { Building } from "./skyline";

/** Lamp posts, or palms in the Caribbean, all along the quay as far as the palazzo. */
const lampPosts = () => Array.from({ length: Math.floor((PIXEL_W - 130) / 90) + 1 }, (_, i) => 40 + i * 90);

/** The seawall with its arches and the steps down to it, as they look at noon. */
export function drawQuay(ctx: CanvasRenderingContext2D, front: Building[]) {
  drawSeawall(ctx);
  drawArchesInSeawall(ctx);
  drawStoneSteps(ctx, front);
}

/** What stands on the quay. The lamps burn after dark. */
export function drawQuayside(ctx: CanvasRenderingContext2D, frame: number, tod: TimeOfDay, theme: ThemeKind, lit: (color: string) => string) {
  if (theme === "caribbean") drawPalmTrees(ctx, frame, lit);
  else drawLampPosts(ctx, tod, frame);
}

function drawSeawall(ctx: CanvasRenderingContext2D) {
  const { seawallTop: top, seawallHeight: height } = ZONE;
  ctx.fillStyle = PALETTE.seawallStone;
  ctx.fillRect(0, top, PIXEL_W, height);
  // Courses of large stones, each half a stone further than the last
  ctx.fillStyle = PALETTE.seawallMortar;
  for (const [course, y] of [4, 8, 12].entries()) {
    ctx.fillRect(0, top + y, PIXEL_W, 1);
    for (let x = (course % 2) * 8; x < PIXEL_W; x += 16) ctx.fillRect(x, top + y + 1, 1, 3);
  }
  // Capstone, and the wet foot of the wall
  ctx.fillStyle = PALETTE.seawallTop;
  ctx.fillRect(0, top, PIXEL_W, 3);
  ctx.fillStyle = PALETTE.seawallMortar;
  ctx.fillRect(0, top + 3, PIXEL_W, 1);
  ctx.fillStyle = PALETTE.seawallShadow;
  ctx.fillRect(0, top + height - 2, PIXEL_W, 3);
}

/** Half the width of an arch in each of its rows, from the keystone down to the water */
const ARCH = [2, 4, 5, 5, 6, 6, 6, 6, 6];

function drawArchesInSeawall(ctx: CanvasRenderingContext2D) {
  const foot = ZONE.seawallTop + ZONE.seawallHeight + 1;
  for (let x = 85; x < PIXEL_W - 100; x += 90) {
    for (const [i, half] of ARCH.entries()) {
      const y = foot - ARCH.length + i;
      ctx.fillStyle = PALETTE.seawallTop;
      ctx.fillRect(x - half - 1, y - (i ? 0 : 1), half * 2 + 2, 1);
      ctx.fillStyle = "#14232b";
      ctx.fillRect(x - half, y, half * 2, 1);
    }
  }
}

function drawStoneSteps(ctx: CanvasRenderingContext2D, front: Building[]) {
  // Between every other pair of buildings, draw stone steps descending to seawall.
  const stepColor = PALETTE.seawallTop;
  const stepShadow = PALETTE.seawallMortar;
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
  const areLampsLit = isDark(tod);
  for (const x of lampPosts()) {
    const baseY = ZONE.seawallTop;
    if (areLampsLit) {
      const flick = ((frame + x) % 60) < 50 ? 1 : 0.7;
      for (const [r, strength] of [[13, 0.07], [9, 0.1], [5, 0.2]]) {
        ctx.fillStyle = `rgba(255,214,110,${(strength * flick).toFixed(2)})`;
        fillDisc(ctx, x, baseY - 15, r);
      }
    }
    // Post
    ctx.fillStyle = "#1a1410";
    ctx.fillRect(x, baseY - 12, 1, 12);
    // Crossbar
    ctx.fillRect(x - 1, baseY - 13, 3, 1);
    // Lamp body
    ctx.fillStyle = areLampsLit ? "#ffde3c" : "#3a3028";
    ctx.fillRect(x - 1, baseY - 16, 3, 3);
    ctx.fillStyle = "#1a1410";
    ctx.fillRect(x - 1, baseY - 17, 3, 1);
    if (areLampsLit) {
      ctx.fillStyle = PALETTE.lampGlow;
      ctx.fillRect(x, baseY - 15, 1, 1);
    }
  }
}

function drawPalmTrees(ctx: CanvasRenderingContext2D, frame: number, lit: (color: string) => string) {
  for (const x of lampPosts()) {
    const baseY = ZONE.seawallTop;
    const sway = Math.sin((frame + x) * 0.02) * 1;
    // Trunk
    ctx.fillStyle = lit("#5a3a1c");
    ctx.fillRect(x, baseY - 18, 2, 18);
    ctx.fillStyle = lit("#3a2516");
    ctx.fillRect(x, baseY - 16, 1, 2);
    ctx.fillRect(x, baseY - 10, 1, 2);
    ctx.fillRect(x, baseY - 4, 1, 2);
    // Fronds (5 drooping leaves)
    ctx.fillStyle = lit("#5fa371");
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
    ctx.fillStyle = lit("#86c7ff");
    ctx.fillRect(tx - 1, ty - 4, 3, 1);
    // Coconuts
    ctx.fillStyle = lit("#3a2516");
    ctx.fillRect(tx - 1, ty + 1, 1, 1);
    ctx.fillRect(tx + 2, ty + 1, 1, 1);
  }
}
