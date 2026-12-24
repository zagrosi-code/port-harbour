import { PALETTE } from "./palette";
import { drawHull, type DrawVessel, strokesOf } from "./vessel";

const TIMBER = "#3d3844";
const EDGE = "#6f6875";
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
