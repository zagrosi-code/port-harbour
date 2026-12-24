import { drawPortLabel, drawSelectionRing, type DrawVessel } from "./vessel";

export const drawSailboat: DrawVessel = (ctx, vessel) => {
  const { x, y, width } = vessel;
  // Hull v-shape
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + 2, y, width - 4, 1);
  ctx.fillStyle = "#3a5a78";
  ctx.fillRect(x + 3, y + 1, width - 6, 2);
  ctx.fillRect(x + 5, y + 3, width - 10, 1);
  // Mast
  const mastX = x + Math.floor(width / 2);
  ctx.fillStyle = "#241a10";
  ctx.fillRect(mastX, y - 16, 1, 16);
  // Main sail triangle
  ctx.fillStyle = "#ffffff";
  for (let dy = 0; dy < 14; dy++) {
    const span = 10 - Math.floor(dy * 0.6);
    if (span <= 0) break;
    ctx.fillRect(mastX + 1, y - 14 + dy, span, 1);
  }
  // Sail line shadow
  ctx.fillStyle = "rgba(0,0,0,0.1)";
  for (let dy = 0; dy < 14; dy += 4) {
    ctx.fillRect(mastX + 1, y - 14 + dy, 8 - dy, 1);
  }
  // Jib (front sail)
  for (let dy = 0; dy < 8; dy++) {
    const span = 5 - Math.floor(dy * 0.5);
    if (span <= 0) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(mastX - 1 - span, y - 8 + dy, span, 1);
  }
  drawSelectionRing(ctx, vessel, 22);
  drawPortLabel(ctx, vessel, y + 5);
};
