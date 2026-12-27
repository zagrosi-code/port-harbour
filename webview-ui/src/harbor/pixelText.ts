import small from "../../fonts/quay-small.txt?raw";
import { readGlyphs, strokesOf, type Glyph } from "./glyphs";

const inStrokes = ({ top, rows }: Glyph) => ({ w: rows[0].length, strokes: strokesOf(rows).map((stroke) => ({ ...stroke, y: stroke.y + top })) });
const lettersOf = (bold: boolean) => new Map([...readGlyphs(small, bold)].map(([letter, glyph]) => [letter, inStrokes(glyph)]));
const [LETTERS, BOLD] = [lettersOf(false), lettersOf(true)];
/** How wide a space is, and whatever the font cannot write */
const SPACE = 2;

const drawingsOf = (text: string, bold: boolean) => [...text].map((letter) => (bold ? BOLD : LETTERS).get(letter));

export function textWidth(text: string, bold = false): number {
  return drawingsOf(text, bold).reduce((width, drawing) => width + (drawing?.w ?? SPACE) + 1, -1);
}

/** Writes in the lettering of the harbour, with the top of its capitals here. */
export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, bold = false) {
  ctx.fillStyle = color;
  let left = Math.round(x);
  for (const drawing of drawingsOf(text, bold)) {
    for (const stroke of drawing?.strokes ?? []) ctx.fillRect(left + stroke.x, Math.round(y) + stroke.y, stroke.w, 1);
    left += (drawing?.w ?? SPACE) + 1;
  }
}

/** As much of the text as fits into this width */
export function fitText(text: string, width: number, bold = false): string {
  if (textWidth(text, bold) <= width) return text;
  let kept = text;
  while (kept && textWidth(`${kept}…`, bold) > width) kept = [...kept].slice(0, -1).join("");
  return `${kept.trimEnd()}…`;
}

/** What stands for letters that do not come apart into a plain one and an accent */
const PLAIN: Record<string, string> = { ł: "l", Ł: "L", đ: "d", Đ: "D", ø: "o", Ø: "O", ı: "i", ß: "ss", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE" };

/** The same words without their accents, and a gap for each that has other letters. Nothing if none is left. */
export function inPixelLetters(text: string): string {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").replace(/./gu, (letter) => PLAIN[letter] ?? letter);
  const written = plain.replace(/\S+/gu, (word) => ([...word].every((letter) => LETTERS.has(letter)) ? word : "…"));
  return /[^\s…]/.test(written) ? written : "";
}

// For signs in the town: a bitmap pixel font (3 wide × 5 tall). Each char = 5 row-bit-patterns.
// MSB-first within 3 bits. Renders crisp at any scale.
const FONT5: Record<string, number[]> = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  J: [0b001, 0b001, 0b001, 0b101, 0b010],
  K: [0b101, 0b110, 0b100, 0b110, 0b101],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b111, 0b101, 0b101],
  N: [0b101, 0b111, 0b111, 0b111, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  P: [0b110, 0b101, 0b110, 0b100, 0b100],
  Q: [0b010, 0b101, 0b101, 0b011, 0b001],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b011, 0b100, 0b010, 0b001, 0b110],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b011],
  V: [0b101, 0b101, 0b101, 0b010, 0b010],
  W: [0b101, 0b101, 0b111, 0b111, 0b101],
  X: [0b101, 0b101, 0b010, 0b101, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
  Z: [0b111, 0b001, 0b010, 0b100, 0b111],
  "0": [0b010, 0b101, 0b101, 0b101, 0b010],
  "1": [0b010, 0b110, 0b010, 0b010, 0b111],
  "2": [0b110, 0b001, 0b010, 0b100, 0b111],
  "3": [0b110, 0b001, 0b010, 0b001, 0b110],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
  "5": [0b111, 0b100, 0b110, 0b001, 0b110],
  "6": [0b011, 0b100, 0b110, 0b101, 0b010],
  "7": [0b111, 0b001, 0b010, 0b100, 0b100],
  "8": [0b010, 0b101, 0b010, 0b101, 0b010],
  "9": [0b010, 0b101, 0b011, 0b001, 0b110],
  " ": [0, 0, 0, 0, 0],
  "/": [0b001, 0b001, 0b010, 0b100, 0b100],
  "-": [0b000, 0b000, 0b111, 0b000, 0b000],
  ".": [0b000, 0b000, 0b000, 0b000, 0b010],
  ":": [0b000, 0b010, 0b000, 0b010, 0b000]
};

const FONT_W = 3;

const FONT_H = 5;

const FONT_GAP = 1;

export function pixelTextWidth(text: string): number {
  return text.length * (FONT_W + FONT_GAP) - FONT_GAP;
}

export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string
) {
  ctx.fillStyle = color;
  const upper = text.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    const glyph = FONT5[ch];
    const cx = x + i * (FONT_W + FONT_GAP);
    if (!glyph) continue;
    for (let r = 0; r < FONT_H; r++) {
      const row = glyph[r];
      if (!row) continue;
      for (let c = 0; c < FONT_W; c++) {
        if (row & (1 << (FONT_W - 1 - c))) {
          ctx.fillRect(cx + c, y + r, 1, 1);
        }
      }
    }
  }
}
