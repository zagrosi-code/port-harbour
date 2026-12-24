import { drawHull, drawMast, type DrawVessel } from "./vessel";

const CLOTH = "#fffaf0";
const FOLD = "#d9dcd6";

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
