import { darken, lighten } from "./palette";
import { drawHull, drawMast, type DrawVessel, IVORY, windowColor } from "./vessel";

const BOXES = ["#c86457", "#deb563", "#4b91ad", "#6c9d87"]
  .map((color) => ({ color, lid: lighten(color, 0.3), rib: darken(color, 0.2) }));
const BLUE = "#23607e";

/** Whatever runs in a container. */
export const drawFreighter: DrawVessel = (pixel, vessel, night) => {
  const glass = windowColor(night);
  [2, 3, 3].forEach((tiers, bay) => {
    for (let tier = 0; tier < tiers; tier++) {
      const { color, lid, rib } = BOXES[(vessel.berth + bay * 3 + tier * 5 + bay * tier) % BOXES.length];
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
