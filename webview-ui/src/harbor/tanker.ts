import { PALETTE } from "./palette";
import { DARK, inksOf, paint, sprite } from "./sprites";
import { drawHull, drawLargeHull, drawMast, type DrawVessel, IVORY, windowColor } from "./vessel";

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

const TANK = `
  .LLLLLL.
  LLLLLLLL
  sLLLLLLt
  hssssstt
  hSsssstt
  tttttttt
  hSsssstt
  hSsssstt
  tttttttt
  hSsssstt
  hSsssstt
  tttttttt
`;
const TANKS = [6, 15, 24].flatMap((x) => sprite(x, TANK));
const TANKER_BRIDGE = sprite(33, `
  RRRRRRRRRRRR
  .WWWWWWWWWw.
  .WGGGWGGGWw.
  .WGGGWGGGWw.
  .WWWWWWWWWw.
  .WWWWWWWWWw.
  .WGGWGGWGGw.
  .WGGWGGWGGw.
  .WWWWWWWWWw.
  .WWWWWWWKKw.
  .WGGWGGWKKw.
  .WGGWGGWKKw.
  .WWWWWWWKKw.
  .wwwwwwwKKw.
`);

/** The same at its full size */
export const drawLargeTanker: DrawVessel = (pixel, vessel, night) => {
  drawMast(pixel, vessel, false, 38, -20, 6);
  pixel(42, -17, 2, 3, DARK);
  paint(pixel, TANKS, inksOf(night, { L: "#e6efe9", h: "#d5e2de", S: "#b9ccc8", s: "#9fb6b4", t: "#6f878a" }));
  paint(pixel, TANKER_BRIDGE, inksOf(night, { R: "#c86457" }));
  drawLargeHull(pixel, vessel.width, "#5b4038");
};
