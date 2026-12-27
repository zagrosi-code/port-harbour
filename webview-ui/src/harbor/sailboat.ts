import { PALETTE } from "./palette";
import { WOOD } from "./sprites";
import { drawHull, drawLargeHull, drawMast, type DrawVessel, IVORY } from "./vessel";

const CLOTH = "#fff6e0";
const FOLD = "#e0d3b4";

/** A front end, which goes with every wind. */
export const drawSailboat: DrawVessel = (pixel, vessel, night) => {
  drawMast(pixel, vessel, night, 16, -16, 16, "#e25c66");
  // Main sail with its boom, and a jib before the mast
  for (let i = 0; i < 12; i++) pixel(17, -14 + i, 2 + Math.floor(i * 0.95), 1, i % 4 === 3 ? FOLD : CLOTH);
  pixel(17, -2, 14, 1, "#a57e5b");
  for (let i = 0; i < 11; i++) {
    const span = 1 + Math.floor(i * 0.95);
    pixel(15 - span, -13 + i, span, 1, i % 4 === 3 ? FOLD : CLOTH);
  }
  drawHull(pixel, vessel.width, "#3a5a78", "#ffffff");
};

/** The same at its full size */
export const drawLargeSailboat: DrawVessel = (pixel, vessel) => {
  drawMast(pixel, vessel, false, 22, -32, 32);
  // The main sail bellies out behind the mast, and the jib before it.
  for (let i = 0; i < 26; i++) {
    const [main, jib] = [Math.round(20 * Math.sin((i + 2) / 28 * 1.5)), Math.round(16 * Math.sin((i + 1) / 28 * 1.35))];
    pixel(24, -30 + i, main, 1, i % 7 === 6 ? FOLD : CLOTH);
    pixel(24 + main - 1, -30 + i, 1, 1, FOLD);
    if (i > 2) {
      pixel(21 - jib, -30 + i, jib, 1, i % 7 === 5 ? FOLD : CLOTH);
      pixel(21 - jib, -30 + i, 1, 1, FOLD);
    }
  }
  for (const y of [-15, -14, -13]) pixel(24, y, Math.round(20 * Math.sin((y + 32) / 28 * 1.5)), 1, "#d9705f");
  pixel(24, -3, 21, 1, WOOD);
  pixel(27, -2, 12, 2, IVORY);
  pixel(29, -2, 2, 1, PALETTE.window);
  pixel(33, -2, 2, 1, PALETTE.window);
  drawLargeHull(pixel, vessel.width, "#3a5a78");
};
