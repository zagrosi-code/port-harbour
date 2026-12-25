// Paper for the vessels to be drawn on. It knows the colour of every pixel, and reads the numbers.

// A numeral takes three of these columns, and the gap after it a fourth.
const NUMERALS = [
  " #   #  ##  ##  # # ###  ## ### ### ### ",
  "# # ##    #   # # # #   #     # # # # # ",
  "# #  #   #   #  ### ##  ###  #  ### ### ",
  "# #  #  #     #   #   # # # #   # #   # ",
  " #  ### ### ##    # ##  ### #   ### ##  "
];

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

  /** Where a number can be read in full between these edges, in which ink and on what ground. */
  function read(number, { x, y, w, h }) {
    const strokes = [];
    const gaps = [];
    [...String(number)].forEach((digit, i) => NUMERALS.forEach((row, dy) => {
      for (let dx = 0; dx < 3; dx++) (row[digit * 4 + dx] === "#" ? strokes : gaps).push([i * 4 + dx, dy]);
    }));
    const width = String(number).length * 4 - 1;
    for (let top = Math.floor(y); top + 5 <= y + h; top++) {
      for (let left = Math.floor(x); left + width <= x + w; left++) {
        const colorAt = ([dx, dy]) => pixels.get(place(left + dx, top + dy));
        const ink = colorAt(strokes[0]);
        if (!ink || strokes.some((spot) => colorAt(spot) !== ink) || gaps.some((spot) => colorAt(spot) === ink)) continue;
        return { ink, ground: [...new Set(gaps.map(colorAt))], strokes: strokes.map(([dx, dy]) => [left + dx, top + dy]) };
      }
    }
  }

  return { ctx, read, pixels };
}
