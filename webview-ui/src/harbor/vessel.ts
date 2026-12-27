import type { ExpectedPort } from "../../../src/expected";
import type { Reach } from "../../../src/reach";
import type { PortState } from "../state";
import type { Conn } from "../types";
import { darken, lighten } from "./colors";
import type { VesselKind } from "./fleet";
import { strokesOf } from "./glyphs";
import type { LoadSteps } from "./load";
import { PALETTE } from "./palette";
import type { Point } from "./pointer";
import type { Area } from "./view";
import type { Word } from "./words";

/** Where a vessel or an empty berth can be pointed at. */
export interface ShipHit {
  key: string;
  port: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where its hull or its board begins, below cabins, masts and posts. */
  deck: number;
  /** Its number with the lamp, and below it a word that has no room beside them. They lie over everything else. */
  signs: Area[];
  /** Where the middle of this box is while the vessel does not drift. */
  home: Point;
  /** How wide its port history may be without touching a neighbour's. */
  history: number;
  /** What the projects expect at its port. */
  expected: readonly ExpectedPort[];
  /** What its plate says as long as something is not as expected. */
  word?: Word;
  /** Nobody in an empty berth. */
  conn?: Conn;
  /** Who can reach that listener, which takes more than its row to tell. */
  reach?: Reach;
}

/** What vessels measure: how wide they are, how far their masts reach above the deck, and what lies below it. */
export interface Size {
  boat: number;
  yacht: number;
  mast: number;
  hull: number;
  /** How much a word below the number needs */
  plank: number;
}

export const LARGE: Size = { boat: 48, yacht: 72, mast: 32, hull: 12, plank: 10 };
/** For a crowd */
export const SMALL: Size = { boat: 34, yacht: 54, mast: 18, hull: 7, plank: 7 };

/** How wide a small boat is, and with it an empty berth. */
export const BOAT_W = SMALL.boat;

/** What has a berth, and where it is in this frame. */
export interface Moored {
  berth: number;
  /** The left end of its deck. */
  x: number;
  y: number;
  width: number;
  size: Size;
  /** The frame that its motion has come to. */
  tick: number;
  selected: boolean;
  /** What its lamp says. Without it, the lamp is dark. */
  state: PortState | undefined;
  /** Whether others hide its hull. */
  packed: boolean;
  /** Whether others lie over it, so that only its left end is free. */
  cramped: boolean;
  /** Whether the next row lies so close that no word fits between the hulls. */
  tight: boolean;
  hit: Omit<ShipHit, "signs">;
}

/** A listener's vessel. */
export interface Vessel extends Moored {
  conn: Conn;
  kind: VesselKind;
  /** Undefined when the scanner cannot tell. */
  clients: number | undefined;
  /** Yachts turn round to sail back. */
  mirrored: boolean;
  /** What its server takes of the computer. Undefined when nobody can tell. */
  load?: LoadSteps;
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

/** What nobody sees of a hull unless it lies high */
export const BOTTOM = "#8c3b30";

/** The large hull: twelve rows, the bow to the left and a step higher than the deck */
export function drawLargeHull(pixel: Pixel, width: number, color: string) {
  const [shade, light] = [darken(color, 0.25), lighten(color, 0.3)];
  pixel(0, -2, 8, 1, light);
  pixel(0, -1, 10, 1, color);
  pixel(0, 0, width, 1, light);
  pixel(0, 1, width, 2, color);
  pixel(1, 3, width - 1, 2, color);
  pixel(2, 5, width - 2, 2, color);
  pixel(3, 7, width - 4, 2, color);
  pixel(4, 9, width - 6, 1, shade);
  pixel(5, 10, width - 8, 5, BOTTOM);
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
