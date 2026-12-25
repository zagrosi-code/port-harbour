import type { Conn } from "../types";
import { darken } from "./colors";
import type { VesselKind } from "./fleet";
import { PALETTE } from "./palette";
import { pixelTextWidth } from "./pixelText";
import type { Point } from "./pointer";

/** Where a vessel can be pointed at. */
export interface ShipHit {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where its hull begins, below cabins and masts. */
  deck: number;
  /** Where the middle of this box is while the vessel does not drift. */
  home: Point;
  /** How wide its port history may be without touching a neighbour's. */
  history: number;
  conn: Conn;
}

/** A listener's vessel, and where it is in this frame. */
export interface Vessel {
  conn: Conn;
  kind: VesselKind;
  berth: number;
  /** The left end of its deck. */
  x: number;
  y: number;
  width: number;
  /** Undefined when the scanner cannot tell. */
  clients: number | undefined;
  /** The frame that its motion has come to. */
  tick: number;
  /** Yachts turn round to sail back. */
  mirrored: boolean;
  selected: boolean;
  /** Whether others hide its hull. */
  packed: boolean;
  hit: ShipHit;
}

/** Paints a rectangle, measured from the left end of the deck. */
export type Pixel = (x: number, y: number, w: number, h: number, color: string) => void;

export type DrawVessel = (pixel: Pixel, vessel: Vessel, night: boolean) => void;

/** What cabins are painted with, in the light and in the shade. */
export const IVORY = "#fff0ce";
export const IVORY_SHADE = "#d6cfb4";

// A 9 painted on a hull must not look like a 3, so these have more corners than the scene's other numerals.
const NUMERALS = [
  [" # ", "# #", "# #", "# #", " # "],
  [" # ", "## ", " # ", " # ", "###"],
  ["## ", "  #", " # ", "#  ", "###"],
  ["## ", "  #", " # ", "  #", "## "],
  ["# #", "# #", "###", "  #", "  #"],
  ["###", "#  ", "## ", "  #", "## "],
  [" ##", "#  ", "###", "# #", "###"],
  ["###", "  #", " # ", "#  ", "#  "],
  ["###", "# #", "###", "# #", "###"],
  ["###", "# #", "###", "  #", "## "]
].map(strokesOf);

/** The unbroken stretches of a picture written in rows of "#". */
export function strokesOf(rows: string[]) {
  return rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map((run) => ({ x: run.index, y, w: run[0].length })));
}

/** Paints the port number at the left end of the hull, which no neighbour covers, or at the stern of a yacht. */
export function drawNumber(pixel: Pixel, { conn, kind, width, mirrored, packed }: Vessel) {
  const digits = String(conn.port);
  const yacht = kind === "forward";
  const left = mirrored ? width - 5 - pixelTextWidth(digits) : yacht ? 5 : 4;
  const ink = yacht ? PALETTE.hullDeck : "#f4ebcf";
  // A plate stands in for a hull that others hide.
  if (packed) pixel(left - 1, 0, pixelTextWidth(digits) + 2, 7, yacht ? IVORY : PALETTE.hullDeck);
  for (const [i, digit] of [...digits].entries()) {
    for (const { x, y, w } of NUMERALS[Number(digit)]) pixel(left + i * 4 + x, 1 + y, w, 1, ink);
  }
}

/** A hull of seven rows with its bow to the left. */
export function drawHull(pixel: Pixel, width: number, color: string, rail: string) {
  pixel(0, 0, width, 1, rail);
  pixel(0, 1, width, 1, color);
  pixel(1, 2, width - 1, 2, color);
  pixel(2, 4, width - 3, 2, color);
  pixel(3, 6, width - 5, 1, darken(color, 0.4));
}

export function windowColor(night: boolean) {
  return night ? PALETTE.windowGlow : PALETTE.window;
}

/** A mast whose flag flaps in the wind, with a lantern at night. */
export function drawMast(
  pixel: Pixel, { berth, tick }: Vessel, night: boolean, x: number, top: number, height: number, pennant = "#e8c25a"
) {
  pixel(x, top, 1, height, PALETTE.mast);
  const flap = Math.round(Math.sin(tick * 0.15 + berth) * 0.5 + 0.5);
  if (berth === 0 || berth === 3) {
    // The flag of Kurdistan
    pixel(x + 1, top, 4 + flap, 1, "#e25c66");
    pixel(x + 1, top + 1, 4 + flap, 1, "#f0f0f0");
    pixel(x + 1, top + 2, 4 + flap, 1, "#5fa371");
    pixel(x + 3, top + 1, 1, 1, "#ffde3c");
  } else {
    pixel(x + 1, top, 3 + flap, 1, pennant);
    pixel(x + 1, top + 1, 2 + flap, 1, pennant);
  }
  if (night) {
    pixel(x - 1, top + 3, 3, 3, "rgba(255,222,60,0.3)");
    pixel(x, top + 4, 1, 1, "#ffde3c");
  }
}
