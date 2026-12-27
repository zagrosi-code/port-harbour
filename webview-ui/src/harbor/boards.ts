import type { ExpectedPort } from "../../../src/expected";
import { truncate } from "../../../src/text";
import { PALETTE } from "./palette";
import type { Berth } from "./berths";
import { drawPilot, PILOT_AREA } from "./pilot";
import { drawPixelText, drawText, fitText, inPixelLetters, pixelTextWidth, textWidth } from "./pixelText";
import type { TooltipColors } from "./tooltips";
import { plateAt, plateSize, smallPlateSize } from "./plate";
import { BOAT_W, brush, IVORY, LARGE, type Moored, type Pixel, type ShipHit } from "./vessel";
import type { Area } from "./view";
import { isAwaited, type Word, wordForEmpty, WORDS } from "./words";

// What the harbour shows of the ports that the projects expect: an empty berth, and a word on whoever has taken one.

/** The berth of a port that nobody listens at. */
export interface EmptyBerth extends Moored {
  kind: "empty";
  board: Board;
}

/** What hangs between the posts of an empty berth, measured from the left end of the deck that a boat would have there. */
interface Board extends Area {
  /** As much of what the port is called as there is room for. */
  name: string;
  /** Whether that is written in the smallest letters, because no others have room. */
  isFine?: boolean;
}

// The left edges of the posts, which are two pixels thick, and the pieces of a slack rope between them
const POSTS = [2, 30];
const ROPE = [[4, -14, 5], [9, -13, 5], [14, -12, 6], [20, -13, 5], [25, -14, 5]];
/** A longer name would make a board wider than two boats. */
const LONGEST = 16;

const WOOD: TooltipColors = { background: PALETTE.hullDeck, border: "#a57e5b", text: "#f4ebcf" };

// Between which rows below a deck a plank with a word hangs
const PLANK_TOP = 7;
const PLANK_BOTTOM = 14;
/** What a crowd leaves free of each berth, from its left end on: the plate of the highest port, and a pixel before it */
export const FREE_W = 1 + smallPlateSize(65535).w;

/** The row in which the board of a large berth ends */
const LARGE_BOARD_END = 11;
/** How much lower than a deck the boat of the pilot lies there, so that it shows below the board, and how high its lantern hangs above that */
const PILOT_BELOW = 7;
const PILOT_ABOVE = 9;

/** An empty berth in the middle of its place, with this much free water on both sides, and where it can be pointed at. */
export function emptyBerth(
  moored: Pick<EmptyBerth, "berth" | "width" | "size" | "tick" | "packed" | "cramped" | "tight" | "selected">,
  hit: Pick<ShipHit, "key" | "port" | "expected" | "home">, calm: number, room: number
): EmptyBerth {
  const { cramped, packed, tight, width, size } = moored;
  const word = wordForEmpty(hit.expected);
  const state = word === "starting" ? word : "missing";
  if (size === LARGE) {
    const x = Math.round(hit.home.x) - LARGE.boat / 2;
    const board = largeBoard(plateSize(hit.port, word), tight ? "" : nameOf(hit.expected), room + (width - LARGE.boat) / 2);
    const left = Math.min(0, board.x - 1);
    const [top, bottom] = isAwaited(word) && !tight ? [board.y - PILOT_ABOVE, PILOT_BELOW + 14] : [board.y - 5, LARGE.hull + 1];
    return {
      ...moored, kind: "empty", x, y: calm, width: LARGE.boat, board, state,
      hit: { ...hit, word, x: x + left, y: calm + top, w: LARGE.boat - 2 * left, h: bottom - top, deck: calm + board.y, history: 0 }
    };
  }
  // What stands in the water does not drift. A yacht may have left more room than it needs.
  const spare = cramped ? 0 : (width - BOAT_W) / 2;
  const x = Math.round(hit.home.x) - width / 2 + spare;
  const board = cramped ? { name: "", x: 1, y: 0, ...smallPlateSize(hit.port) } : boardOf(hit.expected, room + spare);
  const area = extentOf(board, moored, word);
  return {
    ...moored, kind: "empty", x, y: calm, width: BOAT_W, board, state,
    hit: { ...hit, word, ...area, x: x + area.x, y: calm + area.y, deck: calm + (cramped ? 0 : board.y + 2), history: 0 }
  };
}

/** All that is drawn in an empty berth, measured like its board. */
function extentOf({ x, y, w, h }: Board, { cramped, packed }: Pick<Moored, "cramped" | "packed">, word?: Word): Area {
  const plank = packed ? 0 : plankWidth(word);
  if (cramped) {
    const wide = Math.max(w, plank);
    return { x: x + Math.floor((w - wide) / 2), y, w: wide, h: plank ? PLANK_BOTTOM : h };
  }
  if (!isAwaited(word)) return { x: x - 1, y: -18, w: w + 2, h: 18 + (plank ? PLANK_BOTTOM : 8) };
  const left = Math.min(x - 1, PILOT_AREA.x);
  return { ...PILOT_AREA, x: left, w: BOAT_W - 2 * left };
}

/** Room for the plate, and below it for what the port is called. A name that is too long gets the smallest letters before anything of it is cut. */
function largeBoard(plate: { w: number; h: number }, called: string, room: number): Board {
  const widest = LARGE.boat + 2 * Math.max(0, room - 3) - 6;
  const isFine = textWidth(called) > widest && pixelTextWidth(called) <= widest && isPlain(called);
  const name = isFine ? called : fitText(called, widest);
  const w = Math.max(plate.w + 2, (isFine ? pixelTextWidth : textWidth)(name) + 6);
  const h = plate.h + (name ? 13 : 2);
  return { name, isFine, x: Math.floor((LARGE.boat - w) / 2), w, y: LARGE_BOARD_END - h, h };
}

/** Whether the smallest letters can write it */
const isPlain = (text: string) => !/[^\w /.:-]|_/.test(text);

/** The board with this much free water on both sides. */
function boardOf(expected: readonly ExpectedPort[], room: number): Board {
  const fitting = Math.min(LONGEST, Math.floor((BOAT_W + 2 * room) / 4) - 1);
  // The smallest letters are only these.
  const name = truncate(nameOf(expected).replace(/[^\w/.:-]+|_+/g, " ").trim(), fitting).replace(/ ?…$/, ".");
  const w = Math.max(POSTS[1] + 2 - POSTS[0], pixelTextWidth(name) + 5);
  return { name, x: (BOAT_W - w) / 2, w, ...(name ? { y: -10, h: 15 } : { y: -7, h: 9 }) };
}

/** What the projects call the port, in the letters that the harbour can write. */
function nameOf(expected: readonly ExpectedPort[]) {
  return [...new Set(expected.map(({ label }) => inPixelLetters(label)))].filter(Boolean).join("/");
}

/**
 * Two posts with white heads, and a slack rope between them, or a pilot boat behind the rope. In a crowd
 * the board stands on two sticks.
 */
export function drawEmptyBerth(ctx: CanvasRenderingContext2D, empty: EmptyBerth, night: boolean, colors?: TooltipColors) {
  const { berth, tick, cramped, tight, board, size, hit: { word } } = empty;
  const pixel = brush(ctx, empty);
  const glows = night && !colors;
  if (size === LARGE) {
    drawOutline(pixel);
    for (const x of [board.x + 1, board.x + board.w - 4]) {
      pixel(x, board.y - 2, 3, board.h + 2, WOOD.border);
      pixel(x + 2, board.y - 2, 1, board.h + 2, "#6f5236");
      pixel(x, board.y - 5, 3, 4, night ? "#7d8494" : IVORY);
      pixel(x - 1, 11, 5, 1, "rgba(255,255,255,0.5)");
    }
    if (isAwaited(word) && !tight) {
      drawPilot(ctx, { ...empty, x: empty.x + 7, y: empty.y + PILOT_BELOW }, glows, colors, board.y - PILOT_ABOVE - PILOT_BELOW);
    }
    return;
  }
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
    if (glows) pixel(x - 1, -18, 4, 5, "rgba(255,222,60,0.3)");
    pixel(x, -17, 2, 3, night ? "#ffde3c" : IVORY);
    ripple(x, 2);
  }
  for (const [x, y, w] of ROPE) pixel(x, y, w, 1, PALETTE.ropeColor);
  if (isAwaited(word)) drawPilot(ctx, empty, glows, colors);
}

/** Where a hull should lie, in dashes on the water */
function drawOutline(pixel: Pixel) {
  const [w, h] = [LARGE.boat, LARGE.hull];
  for (let x = 3; x < w - 3; x += 6) pixel(x, h - 1, 4, 1, WORDS.missing.background);
}

/** The board with what the port is called. On a small one stands its number too, and on a large one its plate. */
export function drawBoard(ctx: CanvasRenderingContext2D, empty: EmptyBerth, colors = WOOD) {
  if (empty.size === LARGE) {
    const { board: { name, isFine, x, y, w, h } } = empty;
    const pixel = brush(ctx, empty);
    pixel(x, y, w, h, colors.border);
    pixel(x + 1, y + 1, w - 2, h - 2, colors.background);
    const [write, wide, top] = isFine ? [drawPixelText, pixelTextWidth(name), 9] : [drawText, textWidth(name), 10];
    write(ctx, name, empty.x + x + Math.floor((w - wide) / 2), empty.y + y + h - top, colors.text);
  } else drawSmallBoard(ctx, empty, colors);
}

/** Where vessels lie over one another there is only room for the plate. */
function drawSmallBoard(ctx: CanvasRenderingContext2D, empty: EmptyBerth, { background, border, text }: TooltipColors) {
  const { board: { name, x, y, w, h }, cramped } = empty;
  if (cramped) return;
  const pixel = brush(ctx, empty);
  pixel(x, y, w, h, border);
  pixel(x + 1, y + 1, w - 2, h - 2, background);
  drawPixelText(ctx, name, empty.x + x + Math.floor((w - pixelTextWidth(name)) / 2), empty.y + y + 9, text);
}

/** How wide a plank with this word is. That a port is missing is said by its board, which has no room for more. */
const plankWidth = (word?: Word) => !word || word === "missing" ? 0 : pixelTextWidth(WORDS[word].word) + 2;

/** Where the word below a small plate stands. A large one has it inside, and where the rows lie closer than a mast is high there is no room for it. */
export function plankAt(berth: Berth): Area | undefined {
  const { size, packed, hit: { word } } = berth;
  if (size === LARGE || packed || !plankWidth(word)) return;
  const plate = plateAt(berth);
  const w = Math.max(plate.w, plankWidth(word));
  return { x: plate.x + Math.floor((plate.w - w) / 2), y: Math.round(berth.y) + PLANK_TOP, w, h: PLANK_BOTTOM - PLANK_TOP };
}

export function drawPlank(ctx: CanvasRenderingContext2D, berth: Berth, colors?: TooltipColors) {
  const area = plankAt(berth);
  if (!area || !berth.hit.word) return;
  const { word, background, text } = { ...WORDS[berth.hit.word], ...colors };
  ctx.fillStyle = background;
  ctx.fillRect(area.x, area.y, area.w, area.h);
  drawPixelText(ctx, word, area.x + Math.floor((area.w - pixelTextWidth(word)) / 2), area.y + 1, text);
}
