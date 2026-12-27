import { darken, lighten } from "./colors";
import { strHash } from "./hash";
import { PALETTE } from "./palette";
import { DARK, inksOf, paint, sprite } from "./sprites";
import { drawHull, drawLargeHull, drawMast, type DrawVessel, type Vessel, windowColor } from "./vessel";

const HULLS = [PALETTE.hullBlue, PALETTE.hullRed, PALETTE.hullGreen];
const ROPE = "rgba(36,26,16,0.6)";

/** Those of one process have the same colour. */
const paintOf = ({ conn }: Vessel) => HULLS[strHash(conn.process) % HULLS.length];

/** The plain boat */
export const drawTrawler: DrawVessel = (pixel, vessel, night) => {
  const color = paintOf(vessel);
  const glass = windowColor(night);
  pixel(6, -1, 22, 1, PALETTE.hullDeck);
  // Cabin and pilot house
  pixel(11, -5, 14, 4, PALETTE.hullCabin);
  pixel(11, -5, 1, 4, darken(PALETTE.hullCabin, 0.15));
  for (let x = 12; x < 24; x += 3) pixel(x, -4, 2, 2, glass);
  pixel(18, -9, 5, 4, PALETTE.hullCabin);
  pixel(19, -8, 3, 2, glass);
  pixel(10, -6, 16, 1, color);
  pixel(17, -10, 7, 1, color);
  // Rigging from the mast to bow and stern
  for (let i = 0; i < 13; i++) pixel(19 - i, -14 + i, 1, 1, ROPE);
  for (let i = 0; i < 13; i++) pixel(21 + Math.floor(i * 0.7), -14 + i, 1, 1, ROPE);
  drawMast(pixel, vessel, night, 20, -16, 6);
  drawHull(pixel, vessel.width, color, "#ffffff");
};

const TRAWLER = sprite(9, `
  ..RRRRRRRRRRRRRR...............
  ..wWWWWWWWWWWWw................
  ..wGGGGWGGGGWGw........M.......
  ..wGGGGWGGGGWGw........M.......
  ..wGGGGWGGGGWGw.......MM.......
  ..wWWWWWWWWWWWw.......M.M......
  ..wWWWWWWWWWWWw......M..M......
  RRRRRRRRRRRRRRRRRR...M..M......
  .wWWWWWWWWWWWWWWw...M....M.....
  .wWGGWWGGWWGGWKKKw..M....M..NN.
  .wWGGWWGGWWGGWKWKw.M.....M.NNNN
  .wWWWWWWWWWWWWKKKw.M......MNnNN
  .wwwwwwwwwwwwwKKKwBBBBBBBBBNNnN
`);

/** The same at its full size */
export const drawLargeTrawler: DrawVessel = (pixel, vessel, night) => {
  const color = paintOf(vessel);
  drawMast(pixel, vessel, false, 6, -19, 6);
  pixel(20, -16, 2, 3, DARK);
  paint(pixel, TRAWLER, inksOf(night, { R: lighten(color, 0.12), N: "#c9a86a", n: "#94763f" }));
  drawLargeHull(pixel, vessel.width, color);
};
