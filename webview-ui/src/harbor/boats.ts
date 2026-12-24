import type { Conn } from "../types";
import { placeVessels } from "./berths";
import { drawMotorboat } from "./motorboat";
import type { TimeOfDay } from "./palette";
import { drawSailboat } from "./sailboat";
import type { Building } from "./skyline";
import { drawTanker } from "./tanker";
import { drawTrawler } from "./trawler";
import type { DrawVessel, ShipHit, Vessel, VesselType } from "./vessel";
import { drawClubYacht } from "./yacht";

const DRAWINGS: Record<VesselType, DrawVessel> = {
  trawler: drawTrawler, sailboat: drawSailboat, motorboat: drawMotorboat, tanker: drawTanker, yacht: drawClubYacht
};

/** Draws the vessels, and returns where each of them can be pointed at. */
export function drawBoats(
  ctx: CanvasRenderingContext2D,
  buildings: Building[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number,
  timeOfDay: TimeOfDay,
  listeners = buildings.flatMap(b => b.ports)
): ShipHit[] {
  const vessels = placeVessels(buildings, listeners, clients, selectedKey, frame);
  drawBoatWakes(ctx, vessels);
  for (const vessel of vessels) DRAWINGS[vessel.type](ctx, vessel, timeOfDay);
  return vessels.map(({ hit }) => hit);
}

function drawBoatWakes(
  ctx: CanvasRenderingContext2D,
  vessels: Vessel[]
) {
  for (const b of vessels) {
    if (b.type === "yacht" || b.clients === 0) continue;
    const cx = b.cx;
    const cy = b.cy + 4;
    const rx = 16;
    const ry = 5;
    for (let dx = -rx; dx <= rx; dx++) {
      for (let dy = -ry; dy <= ry; dy++) {
        const d = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        if (d > 1) continue;
        const a = (1 - d) * 0.22;
        if (a < 0.05) continue;
        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
        ctx.fillRect(cx + dx, cy + dy, 1, 1);
      }
    }
    for (let i = 0; i < 6; i++) {
      const tx = cx - 14 - i * 3;
      if (tx < 0) break;
      const off = i + 1;
      ctx.fillStyle = `rgba(255,255,255,${(0.4 - i * 0.05).toFixed(2)})`;
      ctx.fillRect(tx, cy - off, 2, 1);
      ctx.fillRect(tx, cy + off, 2, 1);
    }
  }
}
