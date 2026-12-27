import { addScenicHit } from "./hits";
import { PIXEL_W, townEnd, ZONE } from "./palette";
import { standOf } from "./places";

export const FLAG_W = 13;
/** Where the poles of the two flags stand. Both fly over the town, however narrow that is, and neither before the other. */
export const flagPoles = () => {
  const second = Math.min(Math.round(PIXEL_W * 0.6), townEnd() - FLAG_W);
  return [Math.min(Math.round(PIXEL_W * 0.31), second - FLAG_W - 3), second];
};

export function drawFlags(ctx: CanvasRenderingContext2D, frame: number, lit: (color: string) => string) {
  const [kurdish, bulgarian] = flagPoles();
  // Kurdish flag pole behind buildings
  drawPoleFlag(ctx, frame, lit, kurdish, [
    { color: "#e25c66", h: 2 },
    { color: "#f0f0f0", h: 3 },
    { color: "#5fa371", h: 2 }
  ], "kurd");
  // Bulgarian flag pole, also behind buildings, different position
  drawPoleFlag(ctx, frame + 47, lit, bulgarian, [
    { color: "#f0f0f0", h: 2 },
    { color: "#5fa371", h: 3 },
    { color: "#e25c66", h: 2 }
  ], "bg");
}

function drawPoleFlag(
  ctx: CanvasRenderingContext2D,
  frame: number,
  lit: (color: string) => string,
  px: number,
  stripes: { color: string; h: number }[],
  kind: "kurd" | "bg"
) {
  const baseY = ZONE.seawallTop - 2;
  const topY = baseY - 60;
  // Pole
  ctx.fillStyle = lit("#3a2516");
  ctx.fillRect(px, topY, 1, baseY - topY);
  ctx.fillStyle = lit("#ffde3c");
  ctx.fillRect(px, topY - 1, 1, 1);
  // Flag
  const flap = Math.sin(frame * 0.1) * 0.5 + 0.5;
  const fw = 10 + Math.round(flap * 2);
  const fx = px + 1;
  let fy = topY;
  for (const stripe of stripes) {
    ctx.fillStyle = lit(stripe.color);
    ctx.fillRect(fx, fy, fw, stripe.h);
    fy += stripe.h;
  }
  // Kurdish: sun in middle stripe
  if (kind === "kurd") {
    const sx = fx + Math.floor(fw / 2) - 1;
    const sy = topY + 3;
    ctx.fillStyle = lit("#ffde3c");
    ctx.fillRect(sx, sy - 1, 2, 1);
    ctx.fillRect(sx - 1, sy, 4, 1);
    ctx.fillRect(sx, sy + 1, 2, 1);
  }
}

export function drawJukebox(ctx: CanvasRenderingContext2D, frame: number, musicOn: boolean, seen: boolean) {
  const x = standOf("jukebox");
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
