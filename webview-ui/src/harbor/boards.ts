import type { ExpectedPort } from "../../../src/expected";
import { truncate } from "../../../src/text";
import { PALETTE } from "./palette";
import { drawPixelText, pixelTextWidth } from "./pixelText";
import type { TooltipColors } from "./tooltips";
import { brush, drawDigits, IVORY, type Moored, type Pixel } from "./vessel";

// What the harbour shows of the ports that the projects expect: an empty berth, and a word on whoever has taken one.

/** The berth of a port that nobody listens at. */
export interface EmptyBerth extends Moored {
  kind: "empty";
  board: Board;
}

/** What hangs between the posts of an empty berth, measured from the left end of the deck that a boat would have there. */
interface Board {
  /** As much of what the port is called as there is room for. */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

// The left edges of the posts, which are two pixels thick, and the pieces of a slack rope between them
const POSTS = [2, 30];
const ROPE = [[4, -14, 5], [9, -13, 5], [14, -12, 6], [20, -13, 5], [25, -14, 5]];
/** A longer name would make a board wider than two boats. */
const LONGEST = 16;

const WOOD: TooltipColors = { background: PALETTE.hullDeck, border: "#a57e5b", text: "#f4ebcf" };
const PAPER = { background: IVORY, text: PALETTE.hullDeck };

const TAKEN = "TAKEN";
// Between which rows below a deck the plank with that word hangs
const PLANK_TOP = 7;
export const PLANK_BOTTOM = 14;

/** The board for a berth of this width, with as much free water on both sides. Without any there is only room for the number. */
export function boardOf(port: number, expected: readonly ExpectedPort[], width: number, room?: number): Board {
  if (room === undefined) return { name: "", x: 2, y: 0, w: pixelTextWidth(String(port)) + 4, h: 7 };
  const fitting = Math.min(LONGEST, Math.floor((width + 2 * room) / 4) - 1);
  const name = truncate(nameOf(expected), fitting).replace(/ ?…$/, ".");
  const w = Math.max(POSTS[1] + 2 - POSTS[0], pixelTextWidth(name) + 5);
  return { name, x: (width - w) / 2, w, ...(name ? { y: -10, h: 15 } : { y: -7, h: 9 }) };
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

/** Two posts with white heads, which glow at night, and a slack rope between them. In a crowd the board stands on two sticks. */
export function drawEmptyBerth(pixel: Pixel, { berth, tick, cramped, board }: EmptyBerth, night: boolean) {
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
}

/** The number of the port and what it is called. */
export function drawBoard(ctx: CanvasRenderingContext2D, empty: EmptyBerth, { background, border, text } = WOOD) {
  const { board: { name, x, y, w, h }, hit: { port }, cramped } = empty;
  const pixel = brush(ctx, empty);
  const middleOf = (words: string) => x + Math.floor((w - pixelTextWidth(words)) / 2);
  pixel(x, y, w, h, border);
  if (cramped) pixel(x + 1, y, w - 2, h, background);
  else pixel(x + 1, y + 1, w - 2, h - 2, background);
  const top = y + (cramped ? 1 : 2);
  drawDigits(pixel, port, middleOf(String(port)), top, text);
  drawPixelText(ctx, name, empty.x + middleOf(name), empty.y + top + 6, text);
}

/** The word on whoever listens where a project expects another server. */
export function drawTaken(ctx: CanvasRenderingContext2D, vessel: Moored, { background, text }: typeof PAPER = PAPER) {
  const w = pixelTextWidth(TAKEN) + 2;
  const x = vessel.cramped ? 1 : Math.floor((vessel.width - w) / 2);
  brush(ctx, vessel)(x, PLANK_TOP, w, PLANK_BOTTOM - PLANK_TOP, background);
  drawPixelText(ctx, TAKEN, vessel.x + x + 1, vessel.y + PLANK_TOP + 1, text);
}
