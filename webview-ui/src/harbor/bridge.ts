import type { TimeOfDay } from "./daylight";
import { PALETTE, ZONE } from "./palette";
import type { Building } from "./skyline";

/** The alley between the 4th and the 5th building, if it is wide enough for a bridge. */
function bridgeSpan(front: Building[]) {
  if (front.length < 6) return;
  const a = front[3];
  const b = front[4];
  const gapStart = a.x + a.width - 2;
  const gapEnd = b.x + 2;
  if (gapEnd - gapStart < 6) return;
  // Its deck meets both walls below their roofs, even if one house is much lower.
  const bridgeY = Math.max(Math.min(a.topY, b.topY) + 20, Math.max(a.topY, b.topY) + 7);
  return { gapStart, gapEnd, bridgeY };
}

export function drawBridge(ctx: CanvasRenderingContext2D, front: Building[], still: boolean) {
  const span = bridgeSpan(front);
  if (!span) return;
  const { gapStart, gapEnd, bridgeY } = span;
  const w = gapEnd - gapStart;
  // The paved lane, and the top of the deck
  ctx.fillStyle = PALETTE.seawallTop;
  ctx.fillRect(gapStart, ZONE.seawallTop - 8, w, 8);
  ctx.fillRect(gapStart, bridgeY, w, 2);
  ctx.fillStyle = PALETTE.seawallStone;
  ctx.fillRect(gapStart, bridgeY + 2, w, 4);
  // The arch that carries it from wall to wall
  const radius = Math.floor(w / 2);
  for (let dy = 0; dy < radius; dy++) {
    const pier = radius - Math.round(Math.sqrt(radius ** 2 - (radius - dy) ** 2));
    ctx.fillRect(gapStart, bridgeY + 6 + dy, pier, 1);
    ctx.fillRect(gapEnd - pier, bridgeY + 6 + dy, pier, 1);
  }
  // Railing posts
  for (let x = gapStart + 1; x < gapEnd; x += 3) {
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x, bridgeY - 2, 1, 2);
  }
  // Tiny figure crossing
  const phase = still ? (w + 8) / 2 : (performance.now() / 80) % (w + 8);
  const fx = Math.floor(gapStart + phase - 4);
  if (fx >= gapStart && fx < gapEnd) {
    ctx.fillStyle = "#3a5a78";
    ctx.fillRect(fx, bridgeY - 4, 1, 2);
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(fx, bridgeY - 5, 1, 1);
  }
}

export function drawBunting(ctx: CanvasRenderingContext2D, front: Building[]) {
  const span = bridgeSpan(front);
  if (!span) return;
  const { gapStart, gapEnd, bridgeY } = span;
  // Day-of-week colored bunting
  const day = new Date().getDay();
  const palettes: Record<number, string[]> = {
    0: ["#e25c66", "#ffffff", "#e25c66"], // Sun
    1: ["#3a5a78", "#86c7ff", "#3a5a78"], // Mon
    2: ["#5fa371", "#ffde3c", "#5fa371"], // Tue
    3: ["#b464ff", "#e25c66", "#b464ff"], // Wed
    4: ["#ff8c28", "#ffde3c", "#ff8c28"], // Thu
    5: ["#39ff14", "#00f5ff", "#39ff14"], // Fri
    6: ["#ffde3c", "#e25c66", "#ffde3c"]  // Sat
  };
  const cols = palettes[day];
  for (let x = gapStart; x < gapEnd; x += 3) {
    ctx.fillStyle = cols[((x - gapStart) / 3) % cols.length];
    ctx.fillRect(x, bridgeY - 5, 2, 2);
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x, bridgeY - 6, 1, 1);
  }
}

export function drawLovers(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "goldenHour" && tod !== "dusk") return;
  const span = bridgeSpan(front);
  if (!span) return;
  const { gapStart, gapEnd, bridgeY } = span;
  const mid = Math.floor((gapStart + gapEnd) / 2);
  // Two figures kissing (silhouettes)
  ctx.fillStyle = "#241a10";
  ctx.fillRect(mid - 2, bridgeY - 5, 1, 4);
  ctx.fillRect(mid - 2, bridgeY - 6, 1, 1);
  ctx.fillRect(mid, bridgeY - 5, 1, 4);
  ctx.fillRect(mid, bridgeY - 6, 1, 1);
  // Heart
  if (Math.floor(frame / 30) % 2 === 0) {
    ctx.fillStyle = "#e25c66";
    ctx.fillRect(mid - 1, bridgeY - 8, 2, 1);
  }
}
