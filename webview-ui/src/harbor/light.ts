import { parseColor } from "./colors";
import type { SkyPalette } from "./daylight";
import { PALETTE } from "./palette";

/** What shines by itself, and so keeps its colour in the dark. Nothing else on these layers may be painted in one of these colours. */
const SHINING = new Set([PALETTE.windowGlow, PALETTE.lampGlow, ...PALETTE.neon].map((color) => numberOf(...parseColor(color))));

function numberOf(red: number, green: number, blue: number) {
  return (red << 16) | (green << 8) | blue;
}

/** What the light and the air leave of the red, the green or the blue of a colour */
const shone = (part: number, light: number, haze: number, air: number) => part * light * (1 - haze) + air * haze;

/** The same light for what is painted on top of the layers in every frame, and belongs to the town */
export function inLight({ light, haze, hazeColor }: SkyPalette): (color: string) => string {
  const air = parseColor(hazeColor);
  return (color) => `rgb(${parseColor(color).map((part, i) => Math.round(shone(part, light[i], haze, air[i]))).join(",")})`;
}

/**
 * Puts what has been painted on a layer into the light of the hour. The town is painted in its colours at noon, and only
 * this knows what becomes of them at night, in the rain or in fog.
 */
export function putInLight(ctx: CanvasRenderingContext2D, { light: [r, g, b], haze, hazeColor }: SkyPalette) {
  if (r === 1 && g === 1 && b === 1 && !haze) return;
  const [hr, hg, hb] = parseColor(hazeColor);
  const { width, height } = ctx.canvas;
  const picture = ctx.getImageData(0, 0, width, height);
  const { data } = picture;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3] || SHINING.has(numberOf(data[i], data[i + 1], data[i + 2]))) continue;
    data[i] = shone(data[i], r, haze, hr);
    data[i + 1] = shone(data[i + 1], g, haze, hg);
    data[i + 2] = shone(data[i + 2], b, haze, hb);
  }
  ctx.putImageData(picture, 0, 0);
}
