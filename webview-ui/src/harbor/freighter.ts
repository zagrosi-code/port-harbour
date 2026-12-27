import { darken, lighten } from "./colors";
import { DARK, inksOf, paint, sprite } from "./sprites";
import { drawHull, drawLargeHull, drawMast, type DrawVessel, IVORY, windowColor } from "./vessel";

/** The containers on deck, each with its ribs in the shade and its lid in the light */
const BOXES = ["#c86457", "#deb563", "#4b91ad", "#6c9d87"].map((color) => ({ C: color, c: darken(color, 0.22), L: lighten(color, 0.32) }));
const BLUE = "#23607e";

/** Whatever runs in a container. */
export const drawFreighter: DrawVessel = (pixel, vessel, night) => {
  const glass = windowColor(night);
  [2, 3, 3].forEach((tiers, bay) => {
    for (let tier = 0; tier < tiers; tier++) {
      const { C: color, L: lid, c: rib } = BOXES[(vessel.berth + bay * 3 + tier * 5 + bay * tier) % BOXES.length];
      const x = 3 + bay * 7;
      const y = -4 - tier * 4;
      pixel(x, y, 6, 4, color);
      pixel(x, y, 6, 1, lid);
      pixel(x + 2, y + 1, 1, 3, rib);
      pixel(x + 4, y + 1, 1, 3, rib);
    }
  });
  // Bridge
  pixel(25, -11, 6, 11, IVORY);
  pixel(24, -12, 8, 1, BLUE);
  pixel(25, -10, 6, 2, glass);
  pixel(26, -6, 1, 1, glass);
  pixel(29, -6, 1, 1, glass);
  drawMast(pixel, vessel, night, 28, -17, 5);
  drawHull(pixel, vessel.width, BLUE, "#e8e4d4");
};

const BOX = ["LLLLLLLLL", "CcCcCcCcC", "CcCcCcCcC", "CcCcCcCcC", "CcCcCcCcC", "ccccccccc"].join("\n");
const FREIGHTER_BRIDGE = sprite(35, `
  TTTTTTTTTTT
  .WWWWWWWWw.
  .GGGWGGGGw.
  .GGGWGGGGw.
  .WWWWWWWWw.
  .WWWWWWWWw.
  .WGGWWGGWw.
  .WGGWWGGWw.
  .WWWWWWWWw.
  .WWWWWWWWw.
  .WGGWWGGWw.
  .WGGWWGGWw.
  .WWWWWWWWw.
  .WGGWWKKWw.
  .WGGWWKKWw.
  .WWWWWKKWw.
  .wwwwwKKww.
`);

/** The same at its full size */
export const drawLargeFreighter: DrawVessel = (pixel, vessel, night) => {
  drawMast(pixel, vessel, false, 38, -23, 6);
  pixel(43, -20, 2, 3, DARK);
  [2, 3, 3].forEach((tiers, bay) => {
    for (let tier = 0; tier < tiers; tier++) {
      const inks = BOXES[(vessel.berth + bay * 3 + tier * 5 + bay * tier) % BOXES.length];
      paint((x, y, w, h, color) => pixel(x, y - tier * 6, w, h, color), sprite(4 + bay * 10, BOX), inks);
    }
  });
  paint(pixel, FREIGHTER_BRIDGE, inksOf(night, { T: BLUE }));
  drawLargeHull(pixel, vessel.width, BLUE);
};
