import { PALETTE } from "./palette";
import { IVORY, IVORY_SHADE, type Pixel, windowColor } from "./vessel";

interface Stroke {
  x: number;
  y: number;
  w: number;
  ink: string;
}

/** A picture in letters, each of which stands for a colour, with its last row right above the deck. Dots stay empty. */
export function sprite(left: number, picture: string): Stroke[] {
  const rows = picture.trim().split("\n").map((row) => row.trim());
  return rows.flatMap((row, i) =>
    [...row.matchAll(/([^.])\1*/g)].map((run) => ({ x: left + run.index, y: i - rows.length, w: run[0].length, ink: run[1] })));
}

export function paint(pixel: Pixel, picture: Stroke[], inks: Record<string, string>) {
  for (const { x, y, w, ink } of picture) pixel(x, y, w, 1, inks[ink]);
}

export const [WOOD, DARK] = ["#a57e5b", "#2b211c"];

/** What the letters stand for on every large vessel, and what this one adds */
export const inksOf = (night: boolean, more: Record<string, string> = {}) => ({
  W: IVORY, w: IVORY_SHADE, G: windowColor(night), K: DARK, B: WOOD, M: PALETTE.mast, ...more
});
