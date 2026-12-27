import small from "../../fonts/quay-small.txt?raw";
import { LAMPS, SMALL_LAMPS } from "../signs";
import { shadeColor } from "./beam";
import type { Berth } from "./berths";
import { paintBitmap } from "./bitmaps";
import { readGlyphs, strokesOf } from "./glyphs";
import { draughtOf } from "./load";
import { drawText, textWidth } from "./pixelText";
import type { Point } from "./pointer";
import type { TooltipColors } from "./tooltips";
import { drawDigits, SMALL } from "./vessel";
import type { Area } from "./view";
import { INK, type Word, WORDS } from "./words";

// Every berth has one plate: the lamp of its state in a dark case, and beside it the port. They are one piece, on the hull
// or on the board, so that nobody takes the lamp for a neighbour's. Sidelights stand before screens like this one, painted
// black. Whoever needs somebody, or is on the way, has a word below the number, and the two share one colour of their own.

/** The figures of the ports */
const FIGURES = new Map([...readGlyphs(small)].filter(([letter]) => /\d/.test(letter)).map(([letter, { rows }]) => [letter, strokesOf(rows)]));
const FIGURE_W = 6;
/** The case of the lamp with its rim, as wide as a plate is high, and how much higher a word makes that plate */
const CASE = 11;
const WORD_H = 10;

/** Dark on cream, on every vessel in the same place, so that a glance along the harbour reads the ports. */
const PAINT = { border: "#0a101c", glass: "#0a101c", background: "#fff4d6", text: INK };

/** The same in a crowd, where the figures are smaller, a case is as high as they are with a pixel above and below, and no word fits in. */
const SMALL_CASE = 7;
const SMALL_FIGURE_W = 4;

export function smallPlateSize(port: number) {
  return { w: SMALL_CASE + String(port).length * SMALL_FIGURE_W + 1, h: SMALL_CASE };
}

/** The case, two pixels before the figures, one behind them and the rim. A longer word makes it wider. */
export function plateSize(port: number, word?: Word) {
  const wide = CASE + String(port).length * FIGURE_W + 4;
  return word ? { w: Math.max(wide, textWidth(WORDS[word].word, true) + 6), h: CASE + WORD_H } : { w: wide, h: CASE };
}

/** Where the plate of a berth is. Where the rows lie close together, a word stands on the hull and its number above it. */
export function plateAt(berth: Berth): Area {
  const { x, y, width, hit, tight, size, cramped } = berth;
  if (size === SMALL) {
    const { w, h } = smallPlateSize(hit.port);
    const [left, top] = berth.kind !== "empty" ? [berth.mirrored ? width - 1 - w : 1, 0]
      : cramped ? [berth.board.x, berth.board.y] : [berth.board.x + Math.floor((berth.board.w - w) / 2), berth.board.y + 1];
    return { x: Math.round(x) + left, y: Math.round(y) + top, w, h };
  }
  const { word } = hit;
  const { w, h } = plateSize(hit.port, word);
  const [left, top] = berth.kind === "empty"
    ? [berth.board.x + Math.floor((berth.board.w - w) / 2), berth.board.y + 1]
    // The number of a light vessel stands above the red of its bottom, and that of a heavy one above the water.
    : [berth.mirrored ? width - 4 - w : 3, (tight && word ? -WORD_H : 0) + Math.min(0, draughtOf(berth))];
  return { x: Math.round(x) + left, y: Math.round(y) + top, w, h };
}

/** The middle of its lamp */
export function lampAt(berth: Berth): Point {
  const { x, y } = plateAt(berth);
  const half = ((berth.size === SMALL ? SMALL_CASE : CASE) - 1) / 2;
  return { x: x + half, y: y + half };
}

/**
 * Paints it with the lamp as bright as it is at this moment. A theme can have colours of its own. While somebody else is
 * chosen, whoever is well steps back into the shade with the number too, or in a crowd nobody would find the chosen one.
 */
export function drawPlate(ctx: CanvasRenderingContext2D, berth: Berth, brightness: number, colors?: TooltipColors, shade = 0) {
  const { state, hit } = berth;
  const { port } = hit;
  const { x, y, w, h } = plateAt(berth);
  const word = hit.word && WORDS[hit.word];
  const { border, glass, background, text } = colors ? { ...colors, glass: colors.background } : { ...PAINT, ...word };
  const box = (left: number, top: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + left, y + top, w, h);
  };
  const veil = () => {
    if (!colors && !word && !berth.selected) box(0, 0, w, h, shadeColor(shade));
  };
  if (berth.size === SMALL) {
    // Figures as high as these must not touch a rim, and the case is enough to tell the plate from a pale hull.
    box(0, 0, w, h, background);
    box(0, 0, SMALL_CASE, h, glass);
    drawDigits(box, port, SMALL_CASE + 1, 1, text);
    paintBitmap(ctx, SMALL_LAMPS[state], x + 1, y + 1, brightness);
    veil();
    return;
  }
  const digits = String(port);
  box(0, 0, w, h, border);
  box(1, 1, w - 2, h - 2, background);
  box(0, 0, CASE, CASE, border);
  box(1, 1, CASE - 2, CASE - 2, glass);
  const from = CASE + Math.ceil((w - CASE - 1 - digits.length * FIGURE_W) / 2);
  for (const [i, digit] of [...digits].entries()) {
    for (const stroke of FIGURES.get(digit) ?? []) box(from + i * FIGURE_W + stroke.x, 2 + stroke.y, stroke.w, 1, text);
  }
  if (word) drawText(ctx, word.word, x + Math.floor((w - textWidth(word.word, true)) / 2), y + CASE + 1, text, true);
  paintBitmap(ctx, LAMPS[state], x + 1, y + 1, brightness);
  veil();
}
