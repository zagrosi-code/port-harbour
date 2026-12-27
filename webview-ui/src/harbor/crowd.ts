import { FREE_W } from "./boards";
import { FULL_H, PIXEL_H, PIXEL_W, ZONE } from "./palette";
import { SMALL_CASE } from "./plate";
import { GAP, inTurn, type Place, ROCKS } from "./rows";
import { SMALL } from "./vessel";

// More vessels than that share this much water, from near the quay down to where the Docker events pass, and what a tall window
// has below that. The rows lie so far apart, as long as the numbers need no more of them.
const CROWD = { top: 8, depth: 84, pitch: 26 };
// How far the vessels of a crowd reach over the rows behind them, whose hulls are hidden where those lie closer
export const MAST_H = 20;

const depthOf = () => CROWD.depth + PIXEL_H - FULL_H;
/** How many rows there are as long as every number has room in them */
const usual = () => 1 + Math.floor(depthOf() / CROWD.pitch);
/** From the left end of the first vessel to that of the last one, whatever their rows */
const reach = () => PIXEL_W - SMALL.yacht - GAP - ROCKS.right;

/** Up to so many berths, the usual rows have room for every number. */
export const legible = () => Math.floor(usual() * reach() / FREE_W) + 1 + rowsOf(usual()).open.length;

/** As many rows as the numbers need. The vessels may lie over one another, but each has its left end free, where its number is. */
export function inACrowd(widths: readonly number[]) {
  const depth = depthOf();
  let count = usual();
  while (stepIn(count, widths.length) * count < FREE_W && count * SMALL_CASE <= depth) count++;

  const { rows, open, pitch } = rowsOf(count);
  const step = stepIn(count, widths.length);
  const places = widths.map((width, berth): Place => {
    // Beside the rocks there are only the open rows.
    const after = berth - open.length;
    const row = after < 0 ? open[berth] : rows[after % count];
    const left = ROCKS.right + after * (after < 0 ? ROCKS.right / open.length : step);
    return { ...row, middle: left + width / 2 };
  });
  return { places, pitch };
}

/** From one vessel to the next, whatever their rows */
const stepIn = (count: number, berths: number) => reach() / Math.max(1, berths - 1 - rowsOf(count).open.length);

/** This many rows for a crowd, and those of them that begin at the left edge, below the rocks */
function rowsOf(count: number) {
  const pitch = depthOf() / (count - 1);
  const rows = inTurn(count).map((row) => {
    const calm = ZONE.waterTop + CROWD.top + Math.round(row * pitch);
    return { row, calm, from: calm - MAST_H < ROCKS.bottom ? ROCKS.right : 0 };
  });
  return { rows, open: rows.filter(({ from }) => from === 0), pitch };
}
