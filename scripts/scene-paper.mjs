// Paper for the vessels to be drawn on. It knows the colour of every pixel, and reads the numbers.

import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import "./scene-colors.mjs";

// A test that has no page gets one that says nothing.
globalThis.document ??= { body: { classList: { contains: () => false } } };

// The letterings that the scene writes with, and the figures of a crowd.
const { outputFiles } = await build({
  stdin: {
    contents: `export { drawPixelText, drawText } from "./pixelText"; export { drawDigits } from "./vessel";`,
    resolveDir: fileURLToPath(new URL("../webview-ui/src/harbor/", import.meta.url))
  },
  bundle: true, write: false, format: "esm"
});
const { drawDigits, drawPixelText, drawText } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const patterns = new Map();
/** What these words look like in each lettering: the pixels of their letters, and those between them. */
function patternsOf(words) {
  if (!patterns.has(words)) {
    const figures = (ctx, port, x, y, color) => drawDigits((left, top, w, h) => { ctx.fillStyle = color; ctx.fillRect(left, top, w, h); }, port, x, y, color);
    patterns.set(words, [[drawPixelText], [drawText, false], [drawText, true], ...(/^\d+$/.test(words) ? [[figures]] : [])].map(([draw, bold]) => {
      const { ctx, pixels } = openPaper();
      draw(ctx, words, 100, 100, "#ffffff", bold);
      const spots = [...pixels.keys()].map((spot) => [spot % ACROSS, Math.floor(spot / ACROSS)]);
      const [left, top] = [0, 1].map((side) => Math.min(...spots.map((spot) => spot[side])));
      const strokes = spots.map(([x, y]) => [x - left, y - top]);
      const [w, h] = [0, 1].map((side) => 1 + Math.max(...strokes.map((spot) => spot[side])));
      const gaps = [];
      for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) if (!pixels.has((dy + top) * ACROSS + dx + left)) gaps.push([dx, dy]);
      return { strokes, gaps, w, h };
    }));
  }
  return patterns.get(words);
}

/** Every colour that has been on any paper, by its number. The first is bare paper. */
const colors = [undefined];
const numbers = new Map();
function numberOf(color) {
  if (!numbers.has(color)) numbers.set(color, colors.push(color) - 1);
  return numbers.get(color);
}

const brushes = new Map();
/** Says what this paint makes of the colour below it, both by their numbers. Translucent paint, such as smoke, lets a solid colour through. */
function brushOf(paint) {
  if (!brushes.has(paint)) {
    const [r, g, b, alpha] = paint.startsWith("rgba(") ? paint.match(/[\d.]+/g).map(Number) : [];
    const blend = (ground) => {
      if (alpha === undefined || !ground?.startsWith("#")) return paint;
      const mixed = [r, g, b].map((part, i) =>
        Math.round(part * alpha + parseInt(ground.slice(1 + i * 2, 3 + i * 2), 16) * (1 - alpha)));
      return `#${mixed.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
    };
    // The shade around the beam covers the whole harbour, which has few colours and very many pixels.
    const known = [];
    brushes.set(paint, (ground) => known[ground] ??= numberOf(blend(colors[ground])));
  }
  return brushes.get(paint);
}

// The harbour is 640 pixels wide, and little hangs over its edges.
const ACROSS = 1000;

/** The colour of each painted pixel by its place, which is y * 1000 + x. It reads like a map. */
class Pixels {
  rows = new Map();

  paint(place, brush) {
    const y = Math.floor(place / ACROSS);
    let row = this.rows.get(y);
    if (!row) this.rows.set(y, row = new Uint32Array(ACROSS));
    row[place - y * ACROSS] = brush(row[place - y * ACROSS]);
  }

  get(place) {
    const y = Math.floor(place / ACROSS);
    return colors[this.rows.get(y)?.[place - y * ACROSS] ?? 0];
  }

  has(place) { return this.get(place) !== undefined; }

  *[Symbol.iterator]() {
    for (const [y, row] of [...this.rows].sort(([one], [other]) => one - other)) {
      for (let x = 0; x < ACROSS; x++) if (row[x]) yield [y * ACROSS + x, colors[row[x]]];
    }
  }

  *keys() { for (const [place] of this) yield place; }
  *values() { for (const [, color] of this) yield color; }
  get size() { return [...this].length; }
}

/** How far two colours stand apart, from 1 for the same one to 21 for black on white. */
export function contrast(one, other) {
  const [darker, lighter] = [one, other].map((color) => {
    const [r, g, b] = color.match(/[\da-f]{2}/gi).map((part) => {
      const value = parseInt(part, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }).sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

export function openPaper() {
  const pixels = new Pixels();
  const paint = (x, y, w, h, color) => {
    const brush = brushOf(color);
    for (let py = Math.floor(y); py < y + h; py++) {
      for (let px = Math.floor(x); px < x + w; px++) pixels.paint(py * ACROSS + px, brush);
    }
  };
  const ctx = {
    fillRect(x, y, w, h) { paint(x, y, w, h, this.fillStyle); },
    // Typed text is not made of pixels.
    fillText() {}
  };

  /** Where a number or words can be read in full between these edges, in which ink and on what ground. */
  function read(words, { x, y, w, h }) {
    for (const { strokes, gaps, w: wide, h: high } of patternsOf(String(words))) {
      for (let top = Math.floor(y); top + high <= y + h; top++) {
        for (let left = Math.floor(x); left + wide <= x + w; left++) {
          const colorAt = ([dx, dy]) => pixels.get((top + dy) * ACROSS + left + dx);
          const ink = colorAt(strokes[0]);
          if (!ink || strokes.some((spot) => colorAt(spot) !== ink) || gaps.some((spot) => colorAt(spot) === ink)) continue;
          return { ink, ground: [...new Set(gaps.map(colorAt))], strokes: strokes.map(([dx, dy]) => [left + dx, top + dy]) };
        }
      }
    }
  }

  return { ctx, read, pixels };
}

/** From now on every new canvas of this page is made of paper. Returns the paper of each. */
export function onPaper(document) {
  const papers = new Map();
  const { createElement } = document;
  document.createElement = (name) => {
    const element = createElement(name);
    if (name !== "canvas") return element;
    papers.set(element, openPaper());
    return Object.assign(element, { getContext: () => papers.get(element).ctx });
  };
  return papers;
}
