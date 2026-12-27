import { FREE_W } from "./boards";
import { PIXEL_W, ZONE } from "./palette";

export const YACHT_W = 54;
export const GAP = 4;

// More vessels than that share this much water, from near the quay down to where the Docker events pass.
const CROWD = { top: 8, depth: 78, rows: 4, mostRows: 12 };
// Up to this many berths, four rows have room for every number.
export const LEGIBLE = 90;
// How far the vessels of a crowd may reach over the rows behind them before those need plates for their numbers.
export const MAST_H = 20;
export const PLATE_H = 7;
// Beside the lighthouse, no mast may hide the rocks, the keeper or his parrot.
export const ROCKS = { right: 42, bottom: ZONE.waterTop + 7 };

/** As many rows as the numbers need. The vessels may lie over one another, but each has its left end free, where its number is. */
export function inACrowd(berths: readonly { width: number }[]) {
  let count = CROWD.rows;
  let crowd = rowsOf(count, berths.length);
  while (crowd.step * count < FREE_W && count < CROWD.mostRows) crowd = rowsOf(++count, berths.length);

  const { rows, open, step, pitch } = crowd;
  const places = berths.map(({ width }, berth) => {
    // Beside the rocks there are only the open rows.
    const after = berth - open.length;
    const row = after < 0 ? open[berth] : rows[after % count];
    const left = ROCKS.right + after * (after < 0 ? ROCKS.right / open.length : step);
    return { ...row, middle: left + width / 2 };
  });
  return { places, pitch };
}

/** This many rows for a crowd, every other one first, so that no vessel lies right in front of another. */
function rowsOf(count: number, berthCount: number) {
  const pitch = CROWD.depth / (count - 1);
  const rows = Array.from({ length: count }, (_, row) => {
    const calm = ZONE.waterTop + CROWD.top + Math.round(row * pitch);
    return { row, calm, from: calm - MAST_H < ROCKS.bottom ? ROCKS.right : 0 };
  }).sort((a, b) => a.row % 2 - b.row % 2);
  const open = rows.filter(({ from }) => from === 0);
  // From one vessel to the next, whatever their rows
  const step = (PIXEL_W - YACHT_W - GAP - ROCKS.right) / (berthCount - 1 - open.length);
  return { rows, open, step, pitch };
}
