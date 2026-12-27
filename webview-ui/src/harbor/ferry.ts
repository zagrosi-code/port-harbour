import { inksOf, paint, sprite } from "./sprites";
import { drawHull, drawLargeHull, drawMast, type DrawVessel, IVORY, IVORY_SHADE, windowColor } from "./vessel";

const GREEN = "#2f6860";

/** An API, which carries passengers to and fro. */
export const drawFerry: DrawVessel = (pixel, vessel, night) => {
  const glass = windowColor(night);
  if (vessel.clients) {
    for (let i = 0; i < 3; i++) {
      const age = ((vessel.tick + i * 20) % 60) / 60;
      const size = 1 + Math.round(age);
      const smoke = `rgba(211,211,211,${(0.7 * (1 - age)).toFixed(2)})`;
      pixel(23 + Math.round(age * 7), -14 - Math.round(age * 4), size + 1, size, smoke);
    }
  }
  // Funnel
  pixel(21, -13, 4, 7, "#c86457");
  pixel(21, -13, 4, 1, "#241a10");
  pixel(21, -11, 4, 1, IVORY);
  // Bridge deck
  pixel(8, -10, 11, 4, IVORY);
  pixel(7, -11, 13, 1, GREEN);
  pixel(9, -9, 3, 2, glass);
  pixel(13, -9, 2, 2, glass);
  pixel(16, -9, 2, 2, glass);
  // Passenger deck
  pixel(4, -5, 26, 4, IVORY);
  pixel(4, -1, 26, 1, IVORY_SHADE);
  pixel(3, -6, 28, 1, GREEN);
  for (let x = 6; x < 29; x += 3) pixel(x, -4, 2, 2, glass);
  drawMast(pixel, vessel, night, 11, -16, 5);
  drawHull(pixel, vessel.width, GREEN, IVORY);
};

const FERRY = sprite(3, `
  ..........................KKKKKK.........
  ..........................FFFFFF.........
  ..........................WWWWWW.........
  ....TTTTTTTTTTTTTTTTT.....FFFFFF.........
  .....WWWWWWWWWWWWWWw......FFFFFF.........
  .....WGGGWGGGWGGGWGw......FFFFFF.........
  .....WGGGWGGGWGGGWGw......FFFFFF.........
  .....WWWWWWWWWWWWWWw......FFFFFF.........
  .TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT.
  ..WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWw..
  ..WGGWGGWGGWGGWGGWGGWGGWGGWGGWGGWGGWGGw..
  ..WGGWGGWGGWGGWGGWGGWGGWGGWGGWGGWGGWGGw..
  ..WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWw..
  ..wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww..
`);

/** The same at its full size */
export const drawLargeFerry: DrawVessel = (pixel, vessel, night) => {
  drawMast(pixel, vessel, false, 11, -19, 6);
  paint(pixel, FERRY, inksOf(night, { F: "#c86457", T: GREEN }));
  drawLargeHull(pixel, vessel.width, GREEN);
};
