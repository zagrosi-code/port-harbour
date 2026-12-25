import type { ExpectedPort } from "../../../src/expected";
import type { EmptyBerth } from "./boards";
import { PALETTE } from "./palette";
import type { TooltipColors } from "./tooltips";
import { BOAT_W, brush, drawHull, type Pixel, strokesOf } from "./vessel";
import type { Area } from "./view";

// The harbour master sends his pilot boat to the berth of a server that is on its way. It wears the colours of his coat.

/** What its hull says. After a minute without a server it is late, which is no failure. */
export type Signal = "COMING" | "LATE";

export const COAT: TooltipColors = { background: "#1a3a78", border: "#ffde3c", text: "#f4ebcf" };

/** Its hull lies below the board. */
const HULL_TOP = 7;
const MAST_TOP = -21;

/** What a mark at the number takes up in a crowd, where nothing else of a berth can be seen. */
export const ARROW_W = 4;
const ARROW = strokesOf(["#  ", " # ", "#  "]);

/** Whether a server is on its way to a port, for whoever of these expects it. */
export function signalOf(expected: readonly ExpectedPort[]): Signal | undefined {
  const starts = expected.map(({ start }) => start?.is);
  return starts.includes("coming") ? "COMING" : starts.includes("silent") ? "LATE" : undefined;
}

/** Where it lies, measured from the left end of a deck in its berth, with a pixel of water around it. */
export const PILOT_AREA: Area = { x: -1, y: MAST_TOP - 1, w: BOAT_W + 2, h: 37 };

/** The boat without its word, which nothing in front may hide. */
export function drawPilot(ctx: CanvasRenderingContext2D, berth: EmptyBerth, night: boolean, { background, border } = COAT) {
  drawLantern(brush(ctx, berth), 16, MAST_TOP, HULL_TOP - MAST_TOP, berth.tick + berth.berth * 9, night);
  drawHull(brush(ctx, { ...berth, y: berth.y + HULL_TOP }), BOAT_W, background, border);
}

/** A pole with a lantern that hangs from its arm and swings. */
export function drawLantern(pixel: Pixel, x: number, y: number, height: number, tick: number, lit: boolean) {
  pixel(x, y, 1, height, PALETTE.mast);
  pixel(x, y, 4, 1, PALETTE.mast);
  const left = x + 2 + Math.round(Math.sin(tick * 0.1));
  if (lit) pixel(left - 1, y + 1, 4, 4, "rgba(255,222,60,0.3)");
  pixel(left, y + 1, 2, 1, PALETTE.mast);
  pixel(left, y + 2, 2, 2, "#ffde3c");
}

/** Points at a number that begins there. */
export function drawArrow(pixel: Pixel, left: number, top: number, ink: string) {
  for (const { x, y, w } of ARROW) pixel(left - ARROW_W + x, top + 1 + y, w, 1, ink);
}
