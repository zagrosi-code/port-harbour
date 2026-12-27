import type { Conn } from "../types";
import { drawBeam, drawShade, type Pool, turnBeam } from "./beam";
import { type Berth, type Fleet, placeVessels } from "./berths";
import { drawBoard, drawEmptyBerth, drawPlank, plankAt } from "./boards";
import { isDark, type TimeOfDay } from "./daylight";
import { drawFerry, drawLargeFerry } from "./ferry";
import type { VesselKind } from "./fleet";
import { drawFreighter, drawLargeFreighter } from "./freighter";
import { drawGhostShip, drawLargeGhostShip } from "./ghost";
import { draughtOf, drawSmoke, sunk } from "./load";
import { plateAt } from "./plate";
import { drawLargeSailboat, drawSailboat } from "./sailboat";
import type { Building } from "./skyline";
import { drawGleam, drawGlow, drawState } from "./states";
import { drawLargeTanker, drawTanker } from "./tanker";
import type { TooltipColors } from "./tooltips";
import { drawNetworkGraph } from "./traffic";
import { drawLargeTrawler, drawTrawler } from "./trawler";
import { brush, type DrawVessel, LARGE, type Pixel, type ShipHit, SMALL, type Vessel } from "./vessel";
import type { Area } from "./view";
import { drawClubYacht, drawLargeYacht, drawMooring, drawWash } from "./yacht";

/** Each kind at its full size, and as small as in a crowd */
const DRAWINGS: Record<VesselKind, [large: DrawVessel, small: DrawVessel]> = {
  plain: [drawLargeTrawler, drawTrawler],
  frontend: [drawLargeSailboat, drawSailboat],
  api: [drawLargeFerry, drawFerry],
  database: [drawLargeTanker, drawTanker],
  container: [drawLargeFreighter, drawFreighter],
  forward: [drawLargeYacht, drawClubYacht],
  ghost: [drawLargeGhostShip, drawGhostShip]
};

// Rows that lie over one another, thickest under the middle of the hull.
const FOAM = [[5, 7, 24, 0.09], [9, 7, 16, 0.07], [7, 8, 20, 0.08], [11, 8, 12, 0.05], [11, 9, 12, 0.06]];

/** How all that lies in the harbour is shown */
export interface Look {
  /** Whether nothing may move by itself. Then `frame` does not count up. */
  still?: boolean;
  /** Whether a choice puts all that the lighthouse does not shine on in the shade */
  dimsOthers?: boolean;
  networkGraph?: boolean;
  /** What a high-contrast theme asks for. */
  colors?: TooltipColors;
}

/** Draws a vessel for every listener and an empty berth for every expected port without one, and returns where each of them can be pointed at. */
export function drawBoats(
  ctx: CanvasRenderingContext2D, buildings: Building[], clients: ReadonlyMap<Conn, number>, selectedKey: string | null, frame: number,
  tod: TimeOfDay, { still = false, dimsOthers = false, networkGraph, colors, ...fleet }: Fleet & Look = {}
): ShipHit[] {
  const berths = placeVessels(buildings, clients, selectedKey, frame, fleet);
  const hits = berths.map((berth): ShipHit => ({ ...berth.hit, signs: [plateAt(berth), plankAt(berth)].filter((sign) => sign !== undefined) }));
  const pool = turnBeam(hits, selectedKey, frame, still, tod, dimsOthers);
  if (pool) drawBeam(ctx, pool, tod);
  drawBerths(ctx, berths, {
    night: isDark(tod), still, colors, pool, between: networkGraph ? () => drawNetworkGraph(ctx, hits, clients, frame) : undefined
  });
  return hits;
}

/** Draws them in passes, so that nothing in front of a number or a state hides it. The shade around a beam falls on hulls, and on plates only next to a chosen one. */
export function drawBerths(ctx: CanvasRenderingContext2D, berths: Berth[], { night, still, colors, pool, between }: {
  night: boolean;
  colors?: TooltipColors;
  still: boolean;
  pool?: Pool;
  /** Draws what lies over the hulls and under the plates. */
  between?: () => void;
}) {
  // In the colours of a high-contrast theme a lamp lights up nothing around it.
  const glows = night && !colors;
  if (glows) for (const berth of berths) if (berth.size === LARGE) drawGleam(ctx, berth, still);
  for (const berth of berths) if (berth.kind !== "empty") drawWater(ctx, berth);
  for (const berth of berths) {
    if (berth.kind === "empty") drawEmptyBerth(ctx, berth, night, colors);
    else drawVessel(ctx, berth, night);
  }
  between?.();
  if (pool) drawShade(ctx, pool);
  if (glows) for (const berth of berths) drawGlow(ctx, berth, still);
  // In a crowd a board takes up all of its berth. The corners lie around it, on the water, where no theme paints the ground,
  // and below the numbers of all others.
  for (const { selected, cramped, hit } of berths) if (selected) drawSelection(ctx, hit, cramped && !hit.conn ? 1 : 0, colors);
  for (const berth of berths) if (berth.kind === "empty") drawBoard(ctx, berth, colors);
  // Cabins and sails in front reach over the hulls behind them, and over no plate.
  const isChoice = berths.some(({ selected }) => selected);
  for (const berth of berths) drawState(ctx, berth, still, colors, isChoice ? pool?.shade : undefined);
  for (const berth of berths) drawPlank(ctx, berth, colors);
}

function drawVessel(ctx: CanvasRenderingContext2D, vessel: Vessel, night: boolean) {
  const [large, small] = DRAWINGS[vessel.kind];
  const pixel = sunk(brush(ctx, vessel, vessel.mirrored), draughtOf(vessel), vessel.size);
  if (vessel.size === LARGE) {
    drawSmoke(pixel, vessel);
    large(pixel, vessel, night);
  } else small(pixel, vessel, night);
}

/** What a vessel does to the water around it */
function drawWater(ctx: CanvasRenderingContext2D, vessel: Vessel) {
  if (vessel.size === LARGE) drawLargeWake(brush(ctx, vessel, vessel.mirrored), vessel);
  else if (vessel.kind === "forward") drawWash(brush(ctx, vessel, vessel.mirrored), vessel);
  else if (vessel.clients) drawWake(brush(ctx, vessel));
}

/** Four corners around what is chosen, or this many pixels outside of it */
function drawSelection(ctx: CanvasRenderingContext2D, { x, y, w, h }: Area, margin: number, colors?: TooltipColors) {
  const [left, top, right, bottom] = [x - margin - 2, y - margin - 1, x + w + margin + 1, y + h + margin + 1];
  const long = 7;
  for (const [thick, color] of [[3, colors?.background ?? "#1d1712"], [1, colors?.border ?? "#fff4d6"]] as const) {
    ctx.fillStyle = color;
    const off = (thick - 1) / 2;
    for (const [cx, dx] of [[left, 1], [right, -1]]) {
      for (const [cy, dy] of [[top, 1], [bottom, -1]]) {
        ctx.fillRect(Math.round(dx > 0 ? cx - off : cx - long - off + 1), Math.round(cy - off), long + 2 * off, thick);
        ctx.fillRect(Math.round(cx - off), Math.round(dy > 0 ? cy - off : cy - long - off + 1), thick, long + 2 * off);
      }
    }
  }
}

/** Unbroken foam along the hull of whoever has clients, and a wake that is longer the more there are. Everybody else lies still, and a yacht at its buoy. */
function drawLargeWake(pixel: Pixel, { clients, width, tick, kind }: Vessel) {
  pixel(5, 12, width - 8, 1, "rgba(8,18,34,0.35)");
  const yacht = kind === "forward";
  if (yacht && clients === 0) drawMooring(pixel);
  if (!clients) return;
  const long = Math.min(26, 9 + clients * 3);
  // A yacht sails with its bow to the right.
  const from = yacht ? (x: number, w: number) => width - x - w : (x: number) => x;
  const foam = (x: number, y: number, w: number, strength: number) => pixel(from(x, w), y, w, 1, `rgba(255,255,255,${strength})`);
  const beat = Math.floor(tick / 7) % 2;
  foam(-3 - beat, 11, 7, 0.95);
  foam(-5 - beat, 12, width + 5 + beat + Math.floor(long / 2), 0.9);
  foam(1, 13, width - 6, 0.45);
  foam(width - 4, 10, long, 0.75);
  foam(width + 2, 14 + beat, long - 4, 0.6);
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
