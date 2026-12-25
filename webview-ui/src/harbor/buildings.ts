import { clientTotal, type ThemeKind } from "../types";
import { drawCathedral, type TowerClock } from "./cathedral";
import { darken, desat, lighten } from "./colors";
import type { SkyPalette } from "./daylight";
import { drawBalcony, drawDoor, drawFlowers, drawLaundry, drawWindows, drawWindowsBack } from "./facades";
import { strHash } from "./hash";
import { addScenicHit } from "./hits";
import { PALETTE, PIXEL_W, ZONE } from "./palette";
import { drawRoof } from "./roofs";
import { bellTower, type Building, buildingKey } from "./skyline";

// From the foot of the distant town down to the quay
const PAVING_H = 8;

/** The houses, and the ground between them. The back row stands behind it. */
export function drawTown(ctx: CanvasRenderingContext2D, buildings: Building[], sky: SkyPalette, theme: ThemeKind, clock: TowerClock) {
  for (const b of buildings) if (b.back) drawBuilding(ctx, b, sky, theme, clock);
  ctx.fillStyle = PALETTE.seawallTop;
  ctx.fillRect(0, ZONE.seawallTop - PAVING_H, PIXEL_W, PAVING_H);
  for (const b of buildings) if (!b.back) drawBuilding(ctx, b, sky, theme, clock);
}

function drawBuilding(ctx: CanvasRenderingContext2D, b: Building, sky: SkyPalette, theme: ThemeKind, clock: TowerClock) {
  const ambient = sky.ambient;
  const nightDarken = (1 - ambient) * 0.45;
  const rawWall = b.back ? desat(b.wallColor, 0.45) : b.wallColor;
  const wall = nightDarken > 0 ? darken(rawWall, nightDarken) : rawWall;
  ctx.fillStyle = wall;
  ctx.fillRect(b.x, b.topY, b.width, b.height);
  // Side shading
  ctx.fillStyle = darken(wall, 0.1);
  ctx.fillRect(b.x, b.topY, 1, b.height);
  ctx.fillStyle = lighten(wall, 0.07);
  ctx.fillRect(b.x + b.width - 1, b.topY, 1, b.height);

  // Stepped facade: random shallow setback near top for some buildings
  if (!b.back && b.height > 50 && (strHash(b.process) >> 8) % 3 === 0) {
    const setbackH = 8;
    const setbackInset = 4;
    ctx.fillStyle = darken(wall, 0.05);
    ctx.fillRect(b.x + setbackInset, b.topY, b.width - setbackInset * 2, setbackH);
  }

  drawRoof(ctx, b, theme);

  if (b.isCathedralAnchor) drawCathedral(ctx, b, clock);

  if (!b.back) {
    drawWindows(ctx, b, sky);
    drawDoor(ctx, b);
    if (b.hasBalcony) drawBalcony(ctx, b);
    if (b.hasFlowers) drawFlowers(ctx, b);
    if (b.hasLaundry) drawLaundry(ctx, b);
  } else {
    drawWindowsBack(ctx, b);
  }
}

/** Lets Mikaela's window and every building in the front row be pointed at. */
export function addBuildingHits(front: Building[]) {
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (cathedral) {
    const tower = bellTower(cathedral);
    addScenicHit({
      key: "princess",
      x: tower.x + 1,
      y: tower.top + 24,
      w: 10,
      h: 8,
      lines: ["princess Mikaela", "of the tower", "waving hello"]
    });
  }
  for (const b of front) {
    const clients = clientTotal(b.ports);
    addScenicHit({
      key: buildingKey(b),
      x: b.x,
      y: b.topY,
      w: b.width,
      h: b.height,
      lines: [
        b.process,
        `${b.ports.length} listening port${b.ports.length === 1 ? "" : "s"}`,
        clients === "1" ? "1 client" : `${clients} clients`,
        `ports: ${b.ports.slice(0, 4).map((p) => p.port).join(" ")}${b.ports.length > 4 ? " …" : ""}`
      ]
    });
  }
}
