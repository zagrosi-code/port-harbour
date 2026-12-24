import { PALETTE } from "./palette";
import { drawHull, drawMast, type DrawVessel, IVORY, windowColor } from "./vessel";

const LID = "#dfe8e2";
const BAND = "#71898c";

/** A database or a queue, which holds what others bring. */
export const drawTanker: DrawVessel = (pixel, vessel, night) => {
  const glass = windowColor(night);
  for (const x of [4, 11, 18]) {
    pixel(x, -8, 6, 8, "#9fb6b4");
    pixel(x, -7, 1, 7, "#c4d4d0");
    pixel(x + 5, -7, 1, 7, BAND);
    pixel(x + 1, -9, 4, 1, LID);
    pixel(x, -8, 6, 1, LID);
    pixel(x, -5, 6, 1, BAND);
    pixel(x, -2, 6, 1, BAND);
  }
  pixel(25, -9, 7, 9, IVORY);
  pixel(24, -10, 9, 1, "#c86457");
  pixel(26, -8, 2, 2, glass);
  pixel(29, -8, 2, 2, glass);
  pixel(26, -4, 2, 2, glass);
  pixel(29, -4, 2, 4, PALETTE.window);
  drawMast(pixel, vessel, night, 28, -16, 6, "#5fa371");
  drawHull(pixel, vessel.width, "#4b3a33", "#c86457");
};
