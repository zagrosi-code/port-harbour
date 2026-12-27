import type { Bitmap } from "../pixels";
import { parseColor } from "./colors";

/** The same colours that the page has, for signs that are drawn in the picture as well. */
const pageColors = new Map<string, string>();

/** The value of a colour of the page, such as "var(--ok)". The scene is drawn far more often than a theme changes. */
export function colorOf(ink: string) {
  const name = /^var\((--[\w-]+)\)$/.exec(ink)?.[1];
  if (!name) return ink;
  const known = pageColors.get(name);
  if (known) return known;
  const color = getComputedStyle(document.body).getPropertyValue(name).trim() || "#ffffff";
  pageColors.set(name, color);
  return color;
}

/** Forgets the colours of the page, whose theme has changed. */
export function forgetPageColors() {
  pageColors.clear();
}

/** Paints a picture in letters with its top left corner here. */
export function paintBitmap(ctx: CanvasRenderingContext2D, { rows, inks }: Bitmap, x: number, y: number, light = 1) {
  for (const [dy, row] of rows.entries()) {
    for (const run of row.matchAll(/([^.])\1*/g)) {
      const color = inks[run[1]] && colorOf(inks[run[1]]);
      if (!color) continue;
      ctx.fillStyle = light === 1 ? color : dim(color, light);
      ctx.fillRect(Math.round(x) + run.index, Math.round(y) + dy, run[0].length, 1);
    }
  }
}

function dim(color: string, light: number) {
  return `rgb(${parseColor(color).map((part) => Math.round(part * light)).join(",")})`;
}
