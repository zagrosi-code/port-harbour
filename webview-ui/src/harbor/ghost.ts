import { strokesOf } from "./glyphs";
import { PALETTE } from "./palette";
import { inksOf, paint, sprite } from "./sprites";
import { drawHull, drawLargeHull, type DrawVessel } from "./vessel";

const TIMBER = "#4a4452";
const EDGE = "#7d7585";
const HOLE = "#15111b";
const CANVAS = "#dde3d6";
const FOLD = "#bcc6b9";
const COLD_LIGHT = "#8ff0dc";

/** What time has left of four square sails, each with the yard it hangs from. */
const SAILS = [
  { x: 17, y: -16, width: 9, rows: ["## ######", "########", "###  ###", "###### ##", " # ##  #"] },
  { x: 6, y: -13, width: 9, rows: ["###### ##", "##  #####", "# #### #", " #  #"] },
  { x: 16, y: -10, width: 12, rows: ["############", "#### #######", "###   ######", "######## ###", "##### #### #", "## ##  ## #", " #   #  #"] },
  { x: 4, y: -8, width: 11, rows: ["###### ####", "###  ######", "#### ### ##", "## ### # #", "#  #     #"] }
].map(({ rows, ...yard }) => ({ ...yard, rags: strokesOf(rows) }));

// Rows of mist on the water below the hull
const MIST = [[1, 7, 13], [18, 7, 12], [4, 8, 24], [10, 9, 12]];

/** A server that was left behind: a square-rigger without a crew, its sails torn and its planks missing. */
export const drawGhostShip: DrawVessel = (pixel, { width, berth, tick }, night) => {
  pixel(21, -18, 1, 18, PALETTE.mast);
  pixel(10, -15, 1, 15, PALETTE.mast);
  for (const { x, y, width: span, rags } of SAILS) {
    pixel(x, y, span, 1, PALETTE.mast);
    for (const rag of rags) pixel(x + rag.x, y + 1 + rag.y, rag.w, 1, rag.y % 3 === 2 ? FOLD : CANVAS);
  }
  // Bowsprit
  for (let i = 0; i < 4; i++) pixel(i - 1, i - 4, 2, 1, PALETTE.mast);
  // Stern castle, with a lantern on a post
  const light = night ? COLD_LIGHT : HOLE;
  pixel(28, -4, 6, 4, TIMBER);
  pixel(27, -5, 7, 1, EDGE);
  pixel(29, -3, 1, 2, light);
  pixel(31, -3, 1, 2, light);
  pixel(32, -8, 1, 3, PALETTE.mast);
  if (night) pixel(30, -11, 5, 4, "rgba(143,240,220,0.25)");
  pixel(31, -10, 3, 2, EDGE);
  pixel(32, -10, 1, 2, light);

  drawHull(pixel, width, TIMBER, EDGE);
  // Missing planks
  pixel(26, 2, 4, 2, HOLE);
  pixel(27, 4, 2, 1, HOLE);
  pixel(31, 1, 2, 2, HOLE);

  const drift = Math.round(Math.sin(tick * 0.02 + berth) * 2);
  for (const [x, y, w] of MIST) pixel(x + drift, y, w, 1, "rgba(214,228,224,0.3)");
};

const SQUARE_RIGGER = sprite(2, `
  ....................MMMMMMMMMMMMM..........
  ....................CC.CCCCCCCCC...........
  .....................CCCCC.CCCCC...........
  .....MMMMMMMMMMMMM..CCCC...CCCCC...........
  .....CCCCCCCC.CCC...CCCCCCCCC.CC...........
  .....CC..CCCCCCC....F..CC.FFF..F...........
  .....CCCC.CCCCCCC..........................
  .....F.FFF..FF.F..MMMMMMMMMMMMMMMMM........
  ..................CCCCCCCCCC.CCCCC.........
  ...MMMMMMMMMMMMMM.CCC.CCCCCCCCCCCC.........
  ...CCCCCC.CCCCC...CCCCCCCC..CCCCC..EEEEEEEE
  ...CCC..CCCCCCCC..CCCCC..CCCCCCCC..TTTTTTTT
  ...CCCCCCC.CCCC...CC.CCCCCC.CCC.C..THHTTHHT
  ...CC.CCCCCCC.C...FF..FF.FFF..F....THHTTHHT
  ...F..FF..FFF.....F....F..F........TTTTTTTT
  ....F......F.......................TTTTTTTT
`);

/** The same at its full size */
export const drawLargeGhostShip: DrawVessel = (pixel, vessel, night) => {
  pixel(27, -28, 1, 28, PALETTE.mast);
  pixel(11, -26, 1, 26, PALETTE.mast);
  for (let i = 0; i < 6; i++) pixel(i - 3, i - 7, 2, 1, PALETTE.mast);
  paint(pixel, SQUARE_RIGGER, inksOf(night, { C: "#dde3d6", F: "#aab5a8", T: TIMBER, E: EDGE, H: night ? COLD_LIGHT : HOLE }));
  drawLargeHull(pixel, vessel.width, TIMBER);
  // Missing planks
  pixel(37, 3, 6, 3, HOLE);
  pixel(39, 6, 3, 2, HOLE);
  pixel(43, 8, 2, 2, HOLE);
  const drift = Math.round(Math.sin(vessel.tick * 0.02 + vessel.berth) * 2);
  for (const [x, y, w] of [[-2, 12, 20], [24, 12, 22], [4, 13, 34], [12, 14, 18]]) pixel(x + drift, y, w, 1, "rgba(214,228,224,0.35)");
};
