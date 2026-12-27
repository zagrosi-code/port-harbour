// Round shapes out of whole pixels. A curve of the canvas would have soft edges, which nothing else in the picture has.

/** How far a row of an ellipse reaches to each side, so many rows from its middle */
const halfAt = (row: number, rx: number, ry: number) => Math.round((rx + 0.4) * Math.sqrt(1 - (row / (ry + 0.4)) ** 2));

export function fillDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  for (let row = -r; row <= r; row++) {
    const half = halfAt(row, r, r);
    ctx.fillRect(x - half, y + row, 2 * half + 1, 1);
  }
}

/** The outline of an ellipse, one pixel thick */
export function drawRing(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  for (let row = -ry; row <= ry; row++) {
    const half = halfAt(row, rx, ry);
    // Each row goes on where the one outside of it ends. The two outermost ones are closed.
    const outer = Math.abs(row) + 1;
    const from = outer > ry ? 0 : Math.min(half, halfAt(outer, rx, ry) + 1);
    if (from) for (const left of [x - half, x + from]) ctx.fillRect(left, y + row, half - from + 1, 1);
    else ctx.fillRect(x - half, y + row, 2 * half + 1, 1);
  }
}
