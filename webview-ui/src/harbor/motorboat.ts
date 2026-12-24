import { drawPortLabel, drawSelectionRing, type DrawVessel, portFlagColor } from "./vessel";

export const drawMotorboat: DrawVessel = (ctx, vessel) => {
  const { x, y, width, conn } = vessel;
  // Sleek white hull
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(x + 2, y, width - 4, 2);
  ctx.fillRect(x + 1, y + 1, width - 2, 2);
  ctx.fillRect(x, y + 2, width, 1);
  // Cyan stripe
  ctx.fillStyle = "#00f5ff";
  ctx.fillRect(x + 2, y + 2, width - 4, 1);
  // Cabin (raked)
  ctx.fillStyle = "#3a3a3a";
  ctx.fillRect(x + 4, y - 4, width - 10, 4);
  ctx.fillStyle = "#00d4ff";
  ctx.fillRect(x + 5, y - 3, width - 12, 3);
  // Bow rail
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x + 2, y - 1, 1, 1);
  ctx.fillRect(x + width - 3, y - 1, 1, 1);
  // Antenna
  ctx.fillRect(x + Math.floor(width / 2), y - 9, 1, 5);
  ctx.fillStyle = portFlagColor(conn.port);
  ctx.fillRect(x + Math.floor(width / 2) + 1, y - 9, 2, 2);
  drawSelectionRing(ctx, vessel, 14);
  drawPortLabel(ctx, vessel, y + 4);
};
