import type { TimeOfDay } from "./daylight";
import { PALETTE } from "./palette";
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

/** `lit` puts a colour into the light of the hour. People keep theirs, here as on the quay. */
export function drawBridge(ctx: CanvasRenderingContext2D, front: Building[], still: boolean, lit: (color: string) => string) {
  const span = bridgeSpan(front);
  if (!span) return;
  const { gapStart, gapEnd, bridgeY } = span;
  const w = gapEnd - gapStart;
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const stone = lit(PALETTE.seawallStone);
  // The top of the deck
  box(gapStart, bridgeY, w, 2, lit(PALETTE.seawallTop));
  box(gapStart, bridgeY + 2, w, 4, stone);
  // The arch that carries it from wall to wall
  const radius = Math.floor(w / 2);
  for (let dy = 0; dy < radius; dy++) {
    const pier = radius - Math.round(Math.sqrt(radius ** 2 - (radius - dy) ** 2));
    for (const x of [gapStart, gapEnd - pier]) box(x, bridgeY + 6 + dy, pier, 1, stone);
  }
  // Railing posts
  for (let x = gapStart + 1; x < gapEnd; x += 3) box(x, bridgeY - 2, 1, 2, lit("#241a10"));
  // Tiny figure crossing
  const phase = still ? (w + 8) / 2 : (performance.now() / 80) % (w + 8);
  const fx = Math.floor(gapStart + phase - 4);
  if (fx >= gapStart && fx < gapEnd) {
    box(fx, bridgeY - 4, 1, 2, "#3a5a78");
    box(fx, bridgeY - 5, 1, 1, "#e2b692");
  }
}

export function drawBunting(ctx: CanvasRenderingContext2D, front: Building[], lit: (color: string) => string) {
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
    5: ["#2a9d8f", "#fff4d6", "#2a9d8f"], // Fri
    6: ["#ffde3c", "#e25c66", "#ffde3c"]  // Sat
  };
  const cols = palettes[day];
  for (let x = gapStart; x < gapEnd; x += 3) {
    ctx.fillStyle = lit(cols[((x - gapStart) / 3) % cols.length]);
    ctx.fillRect(x, bridgeY - 5, 2, 2);
    ctx.fillStyle = lit("#241a10");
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
