import type { ExpectedPort } from "../../../src/expected";
import { truncate } from "../../../src/text";
import { PALETTE } from "./palette";
import { ARROW_W, drawArrow, drawPilot, PILOT_AREA, type Signal, signalOf } from "./pilot";
import { drawPixelText, pixelTextWidth } from "./pixelText";
import type { TooltipColors } from "./tooltips";
import { BOAT_W, brush, drawDigits, IVORY, type Moored, type ShipHit } from "./vessel";
import type { Area } from "./view";

// What the harbour shows of the ports that the projects expect: an empty berth, and a word on whoever has taken one.

/** The berth of a port that nobody listens at. */
export interface EmptyBerth extends Moored {
  kind: "empty";
  board: Board;
  /** What the pilot boat says that waits there for a server. */
  signal?: Signal;
}

/** What hangs between the posts of an empty berth, measured from the left end of the deck that a boat would have there. */
interface Board extends Area {
  /** As much of what the port is called as there is room for. */
  name: string;
}

// The left edges of the posts, which are two pixels thick, and the pieces of a slack rope between them
const POSTS = [2, 30];
const ROPE = [[4, -14, 5], [9, -13, 5], [14, -12, 6], [20, -13, 5], [25, -14, 5]];
/** A longer name would make a board wider than two boats. */
const LONGEST = 16;

const WOOD: TooltipColors = { background: PALETTE.hullDeck, border: "#a57e5b", text: "#f4ebcf" };
export const PAPER = { background: IVORY, text: PALETTE.hullDeck };

// Between which rows below a deck a plank with a word hangs
const PLANK_TOP = 7;
export const PLANK_BOTTOM = 14;
/** What a crowd leaves free of each berth, from its left end on. */
export const FREE_W = 25;

/** An empty berth in the middle of its place, with this much free water on both sides, and where it can be pointed at. */
export function emptyBerth(
  moored: Pick<EmptyBerth, "berth" | "width" | "tick" | "packed" | "cramped" | "selected">,
  hit: Pick<ShipHit, "key" | "port" | "expected" | "home">, calm: number, room: number
): EmptyBerth {
  const { cramped, packed, width } = moored;
  const signal = signalOf(hit.expected);
  // What stands in the water does not drift. A yacht may have left more room than it needs.
  const spare = cramped ? 0 : (width - BOAT_W) / 2;
  const x = Math.round(hit.home.x) - width / 2 + spare;
  const board = cramped ? smallBoard(hit.port, packed && signal ? ARROW_W : 0) : boardOf(hit.expected, room + spare);
  const area = extentOf(board, cramped, packed ? undefined : signal);
  return {
    ...moored, kind: "empty", x, y: calm, width: BOAT_W, board, signal,
    hit: { ...hit, ...area, x: x + area.x, y: calm + area.y, deck: calm + (cramped ? 0 : board.y + 2), history: 0 }
  };
}

/** All that is drawn in an empty berth, measured like its board. */
function extentOf({ x, y, w, h }: Board, cramped: boolean, signal?: Signal): Area {
  if (cramped) return signal ? { x: 0, y, w: FREE_W, h: PLANK_BOTTOM - y } : { x, y, w, h };
  if (!signal) return { x: x - 1, y: -18, w: w + 2, h: 26 };
  const left = Math.min(x - 1, PILOT_AREA.x);
  return { ...PILOT_AREA, x: left, w: BOAT_W - 2 * left };
}

/** Where vessels lie over one another, there is only room for the number and for a mark beside it. */
function smallBoard(port: number, mark: number): Board {
  return { name: "", x: 2 - mark, y: 0, w: mark + pixelTextWidth(String(port)) + 4, h: 7 };
}

/** The board with this much free water on both sides. */
function boardOf(expected: readonly ExpectedPort[], room: number): Board {
  const fitting = Math.min(LONGEST, Math.floor((BOAT_W + 2 * room) / 4) - 1);
  const name = truncate(nameOf(expected), fitting).replace(/ ?…$/, ".");
  const w = Math.max(POSTS[1] + 2 - POSTS[0], pixelTextWidth(name) + 5);
  return { name, x: (BOAT_W - w) / 2, w, ...(name ? { y: -10, h: 15 } : { y: -7, h: 9 }) };
}

/** What the projects call the port, in the letters that the harbour can write. */
function nameOf(expected: readonly ExpectedPort[]) {
  return [...new Set(expected.map(({ label }) => inPixelLetters(label)))].filter(Boolean).join("/");
}

/** Nothing if there is a letter that it cannot write, since the rest would make no sense. */
function inPixelLetters(name: string) {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}/.:-]+/gu, " ").trim();
  return /^[A-Za-z0-9 /.:-]*$/.test(plain) ? plain : "";
}

/**
 * Two posts with white heads, which glow at night, and a slack rope between them, or a pilot boat behind the rope. In a crowd
 * the board stands on two sticks.
 */
export function drawEmptyBerth(ctx: CanvasRenderingContext2D, empty: EmptyBerth, night: boolean, colors?: TooltipColors) {
  const { berth, tick, cramped, board, signal } = empty;
  const pixel = brush(ctx, empty);
  const spread = Math.round(Math.sin(tick * 0.04 + berth) + 1);
  const ripple = (x: number, w: number) => pixel(x - spread, 8, w + 2 * spread, 1, "rgba(255,255,255,0.3)");
  if (cramped) {
    for (const x of [board.x, board.x + board.w - 1]) {
      pixel(x, -2, 1, 10, WOOD.border);
      ripple(x, 1);
    }
    return;
  }
  for (const x of POSTS) {
    pixel(x, -14, 2, 22, WOOD.border);
    if (night) pixel(x - 1, -18, 4, 5, "rgba(255,222,60,0.3)");
    pixel(x, -17, 2, 3, night ? "#ffde3c" : IVORY);
    ripple(x, 2);
  }
  for (const [x, y, w] of ROPE) pixel(x, y, w, 1, PALETTE.ropeColor);
  if (signal) drawPilot(ctx, empty, night, colors);
}

/** The number of the port and what it is called. */
export function drawBoard(ctx: CanvasRenderingContext2D, empty: EmptyBerth, { background, border, text } = WOOD) {
  const { board: { name, x, y, w, h }, hit: { port }, cramped, packed, signal } = empty;
  const pixel = brush(ctx, empty);
  const middleOf = (words: string) => x + Math.floor((w - pixelTextWidth(words)) / 2);
  pixel(x, y, w, h, border);
  if (cramped) pixel(x + 1, y, w - 2, h, background);
  else pixel(x + 1, y + 1, w - 2, h - 2, background);
  const top = y + (cramped ? 1 : 2);
  // An arrow may stand before it on a small board.
  const left = cramped ? 4 : middleOf(String(port));
  drawDigits(pixel, port, left, top, text);
  if (packed && signal) drawArrow(pixel, left, top, text);
  drawPixelText(ctx, name, empty.x + middleOf(name), empty.y + top + 6, text);
}

/** A word below the deck of whoever has a berth. */
export function drawPlank(ctx: CanvasRenderingContext2D, moored: Moored, word: string, { background, text }: typeof PAPER) {
  const w = pixelTextWidth(word) + 2;
  const x = moored.cramped ? Math.min(1, FREE_W - w) : Math.floor((moored.width - w) / 2);
  brush(ctx, moored)(x, PLANK_TOP, w, PLANK_BOTTOM - PLANK_TOP, background);
  drawPixelText(ctx, word, moored.x + x + 1, moored.y + PLANK_TOP + 1, text);
}
