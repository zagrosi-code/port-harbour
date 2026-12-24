import { PALETTE } from "./palette";
import { drawPortLabel, drawSelectionRing, type DrawVessel, portFlagColor } from "./vessel";

export const drawTanker: DrawVessel = (ctx, vessel) => {
  const { x, y, width, conn } = vessel;
  // Low flat hull, long
  ctx.fillStyle = "#3a2c1c";
  ctx.fillRect(x, y, width, 4);
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x, y + 3, width, 1);
  // Deck pipes
  ctx.fillStyle = "#5a4a3a";
  for (let i = 2; i < width - 4; i += 3) {
    ctx.fillRect(x + i, y - 1, 1, 1);
  }
  // Cabin at rear
  ctx.fillStyle = "#cfd4d4";
  ctx.fillRect(x + width - 8, y - 4, 6, 4);
  ctx.fillStyle = PALETTE.window;
  ctx.fillRect(x + width - 7, y - 3, 4, 2);
  // Mast
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x + width - 5, y - 8, 1, 4);
  ctx.fillStyle = portFlagColor(conn.port);
  ctx.fillRect(x + width - 4, y - 8, 3, 2);
  drawSelectionRing(ctx, vessel, 14);
  drawPortLabel(ctx, vessel, y + 5);
};
