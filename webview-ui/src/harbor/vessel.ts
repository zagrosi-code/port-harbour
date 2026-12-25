import type { ExpectedPort } from "../../../src/expected";
import type { Reach } from "../../../src/reach";
import type { Conn } from "../types";
import { darken } from "./colors";
import type { VesselKind } from "./fleet";
import { PALETTE } from "./palette";
import { pixelTextWidth } from "./pixelText";
import type { Point } from "./pointer";

/** Where a vessel or an empty berth can be pointed at. */
export interface ShipHit {
  key: string;
  port: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where its hull or its number begins, below cabins, masts and posts. */
  deck: number;
  /** Where the middle of this box is while the vessel does not drift. */
  home: Point;
  /** How wide its port history may be without touching a neighbour's. */
  history: number;
  /** What the projects expect at its port. */
  expected: readonly ExpectedPort[];
  /** Nobody in an empty berth. */
  conn?: Conn;
  /** Who can reach that listener, which takes more than its row to tell. */
  reach?: Reach;
}

/** How wide a boat is, and with it an empty berth. */
export const BOAT_W = 34;

export type VesselHit = ShipHit & Required<Pick<ShipHit, "conn">>;

/** What has a berth, and where it is in this frame. */
export interface Moored {
  berth: number;
  /** The left end of its deck. */
  x: number;
  y: number;
  width: number;
  /** The frame that its motion has come to. */
  tick: number;
  selected: boolean;
  /** Whether others hide its hull. */
  packed: boolean;
  /** Whether others lie over it, so that only its left end is free. */
  cramped: boolean;
  hit: ShipHit;
}

/** A listener's vessel. */
export interface Vessel extends Moored {
  conn: Conn;
  kind: VesselKind;
  /** Undefined when the scanner cannot tell. */
  clients: number | undefined;
  /** Yachts turn round to sail back. */
  mirrored: boolean;
  /** Whether a project expects another server at its port. */
  taken: boolean;
}

/** Paints a rectangle, measured from the left end of the deck. */
export type Pixel = (x: number, y: number, w: number, h: number, color: string) => void;

export type DrawVessel = (pixel: Pixel, vessel: Vessel, night: boolean) => void;

export function brush(ctx: CanvasRenderingContext2D, { x: left, y: deck, width }: Moored, mirrored = false): Pixel {
  return (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(left + (mirrored ? width - x - w : x), deck + y, w, h);
  };
}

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

const CROSS = strokesOf(["# #", " # ", "# #"]);

/** Paints the port number at the left end of the hull, which no neighbour covers, or at the stern of a yacht. */
export function drawNumber(pixel: Pixel, { conn, kind, width, mirrored, packed, taken }: Vessel) {
  const numberW = pixelTextWidth(String(conn.port));
  const yacht = kind === "forward";
  const left = mirrored ? width - 5 - numberW : yacht ? 5 : 4;
  const ink = yacht ? PALETTE.hullDeck : "#f4ebcf";
  if (packed) {
    // A plate stands in for a hull that others hide. There is no room for a word on whoever has taken a port, only for a cross.
    const mark = taken ? 4 : 0;
    pixel(left - 1 - mark, 0, mark + numberW + 2, 7, yacht ? IVORY : PALETTE.hullDeck);
    if (taken) for (const { x, y, w } of CROSS) pixel(left - mark + x, 2 + y, w, 1, ink);
  }
  drawDigits(pixel, conn.port, left, 1, ink);
}

export function drawDigits(pixel: Pixel, port: number, left: number, top: number, ink: string) {
  for (const [i, digit] of [...String(port)].entries()) {
    for (const { x, y, w } of NUMERALS[Number(digit)]) pixel(left + i * 4 + x, top + y, w, 1, ink);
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
