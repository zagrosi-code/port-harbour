import type { ExpectedPort } from "../../../src/expected";
import type { Conn } from "../types";
import { placeVessels } from "./berths";
import { drawBoard, drawEmptyBerth, drawPlank, PAPER } from "./boards";
import type { TimeOfDay } from "./daylight";
import { drawFerry } from "./ferry";
import type { VesselKind } from "./fleet";
import { drawFreighter } from "./freighter";
import { drawGhostShip } from "./ghost";
import { COAT } from "./pilot";
import { drawSailboat } from "./sailboat";
import type { Building } from "./skyline";
import { drawTanker } from "./tanker";
import type { TooltipColors } from "./tooltips";
import { drawTrawler } from "./trawler";
import { brush, drawNumber, type DrawVessel, type Pixel, type ShipHit } from "./vessel";
import { drawClubYacht, drawWash } from "./yacht";

const DRAWINGS: Record<VesselKind, DrawVessel> = {
  plain: drawTrawler,
  frontend: drawSailboat,
  api: drawFerry,
  database: drawTanker,
  container: drawFreighter,
  forward: drawClubYacht,
  ghost: drawGhostShip
};

// Rows that lie over one another, thickest under the middle of the hull.
const FOAM = [[5, 7, 24, 0.09], [9, 7, 16, 0.07], [7, 8, 20, 0.08], [11, 8, 12, 0.05], [11, 9, 12, 0.06]];

/**
 * Draws a vessel for every listener and an empty berth for every expected port without one, and returns where each of them
 * can be pointed at. A theme can have colours of its own for what is written about expected ports, and `published` has the
 * listeners that Docker names a container for.
 */
export function drawBoats(
  ctx: CanvasRenderingContext2D,
  buildings: Building[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number,
  timeOfDay: TimeOfDay,
  listeners = buildings.flatMap(b => b.ports),
  expected: readonly ExpectedPort[] = [],
  colors?: TooltipColors,
  published: ReadonlyMap<Conn, unknown> = new Map()
): ShipHit[] {
  const night = timeOfDay === "dusk" || timeOfDay === "night" || timeOfDay === "dawn";
  const berths = placeVessels(buildings, listeners, clients, selectedKey, frame, expected, published);
  const empty = berths.filter((berth) => berth.kind === "empty");
  const vessels = berths.filter((berth) => berth.kind !== "empty");
  for (const vessel of vessels) {
    if (vessel.kind === "forward") drawWash(brush(ctx, vessel, vessel.mirrored), vessel);
    else if (vessel.clients) drawWake(brush(ctx, vessel));
  }
  for (const berth of berths) {
    if (berth.kind === "empty") {
      drawEmptyBerth(ctx, berth, night, colors);
      continue;
    }
    DRAWINGS[berth.kind](brush(ctx, berth, berth.mirrored), berth, night);
    if (berth.selected) drawSelectionRing(ctx, berth.hit);
  }
  // Last of all, so that nothing in front of a number hides it.
  for (const vessel of vessels) drawNumber(brush(ctx, vessel), vessel);
  for (const berth of empty) drawBoard(ctx, berth, colors);
  // In a crowd a board takes up all of its berth. The ring lies around it, on the water, where no theme paints the ground.
  for (const { selected, cramped, hit } of empty) if (selected) drawSelectionRing(ctx, hit, cramped ? 1 : 0);
  for (const vessel of vessels) if (vessel.taken && !vessel.packed) drawPlank(ctx, vessel, "TAKEN", colors ?? PAPER);
  for (const berth of empty) if (berth.signal && !berth.packed) drawPlank(ctx, berth, berth.signal, colors ?? COAT);
  return berths.map(({ hit }) => hit);
}

/** A line along the edge of a berth, or this many pixels outside of it. */
function drawSelectionRing(ctx: CanvasRenderingContext2D, { x, y, w, h }: ShipHit, margin = 0) {
  ctx.strokeStyle = "#ffe9a8";
  ctx.lineWidth = 1;
  ctx.strokeRect(x - margin + 0.5, y - margin + 0.5, w + 2 * margin - 1, h + 2 * margin - 1);
}

/** Foam below the hull of a boat under way, and ripples that spread out from its stern. */
function drawWake(pixel: Pixel) {
  for (const [x, y, w, strength] of FOAM) pixel(x, y, w, 1, `rgba(255,255,255,${strength})`);
  for (let i = 0; i < 6; i++) {
    const foam = `rgba(255,255,255,${(0.4 - i * 0.05).toFixed(2)})`;
    pixel(29 + i * 3, 4 - i, 2, 1, foam);
    pixel(29 + i * 3, 6 + i, 2, 1, foam);
  }
}
