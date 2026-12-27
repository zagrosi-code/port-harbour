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
      const spots = [...pixels.keys()].map((spot) => [spot % 1000, Math.floor(spot / 1000)]);
      const [left, top] = [0, 1].map((side) => Math.min(...spots.map((spot) => spot[side])));
      const strokes = spots.map(([x, y]) => [x - left, y - top]);
      const [w, h] = [0, 1].map((side) => 1 + Math.max(...strokes.map((spot) => spot[side])));
      const gaps = [];
      for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) if (!pixels.has((dy + top) * 1000 + dx + left)) gaps.push([dx, dy]);
      return { strokes, gaps, w, h };
    }));
  }
  return patterns.get(words);
}

/** What translucent paint, such as smoke, makes of the solid colour below it. */
function blend(paint, ground) {
  if (!paint.startsWith("rgba(") || !ground?.startsWith("#")) return paint;
  const [r, g, b, alpha] = paint.match(/[\d.]+/g).map(Number);
  const mixed = [r, g, b].map((part, i) =>
    Math.round(part * alpha + parseInt(ground.slice(1 + i * 2, 3 + i * 2), 16) * (1 - alpha)));
  return `#${mixed.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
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
  const pixels = new Map();
  // The harbour is 640 pixels wide, and little hangs over its edges.
  const place = (x, y) => y * 1000 + x;
  const paint = (x, y, w, h, color) => {
    for (let py = Math.floor(y); py < y + h; py++) {
      for (let px = Math.floor(x); px < x + w; px++) {
        const spot = place(px, py);
        pixels.set(spot, blend(color, pixels.get(spot)));
      }
    }
  };
  const ctx = {
    fillRect(x, y, w, h) { paint(x, y, w, h, this.fillStyle); },
    strokeRect(x, y, w, h) {
      for (const side of [y, y + h]) paint(x, side, w + 1, 1, this.strokeStyle);
      for (const side of [x, x + w]) paint(side, y, 1, h + 1, this.strokeStyle);
    },
    // Slanted lines and typed text are not made of pixels.
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillText() {}
  };

  /** Where a number or words can be read in full between these edges, in which ink and on what ground. */
  function read(words, { x, y, w, h }) {
    for (const { strokes, gaps, w: wide, h: high } of patternsOf(String(words))) {
      for (let top = Math.floor(y); top + high <= y + h; top++) {
        for (let left = Math.floor(x); left + wide <= x + w; left++) {
          const colorAt = ([dx, dy]) => pixels.get(place(left + dx, top + dy));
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
