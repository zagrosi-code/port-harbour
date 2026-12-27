import { FULL_H, PIXEL_H, PIXEL_W, ZONE } from "./palette";
import { GAP, inTurn, type Place, ROCKS } from "./rows";
import { LARGE } from "./vessel";

/** Rows of large vessels: where the first deck lies, how far the next ones are, and how full a row may be */
const FOUR_ROWS = { count: 4, top: 20, pitch: 24, full: 0.98 };
const LAYOUTS = [
  { count: 2, top: 34, pitch: 44, full: 0.86 },
  { count: 3, top: 27, pitch: 32, full: 0.96 },
  FOUR_ROWS
];

/** So far apart they still lie in one harbour. */
const WIDEST_PITCH = 60;

/** A tall window has deeper water. There the rows lie further apart, so that no mast reaches over the row behind it, and more of them have room. */
function layouts() {
  const deeper = PIXEL_H - FULL_H;
  const more = Array.from({ length: Math.floor(deeper / FOUR_ROWS.pitch) }, (_, i) => ({ ...FOUR_ROWS, count: FOUR_ROWS.count + 1 + i }));
  return [...LAYOUTS, ...more].map(({ count, pitch, ...layout }) => {
    const spare = deeper - Math.max(0, count - FOUR_ROWS.count) * pitch;
    return { ...layout, rows: inTurn(count), pitch: Math.min(WIDEST_PITCH, pitch + Math.floor(spare / count)) };
  });
}

// So many times its width a boat has for itself in a row, as long as there are few. So they lie beside the lighthouse, where the
// view opens, and stay where they are when one more is needed.
const AIRY = 2.2;

/** Every vessel at its full size, in as few rows as have room for them. Undefined if none have. */
export function atLarge(widths: readonly number[]) {
  for (const { rows, top, pitch, full } of layouts()) {
    const shares = rows.map((): number[] => []);
    for (const berth of widths.keys()) shares[berth % rows.length].push(berth);
    const lanes = rows.map((row, i) => {
      const calm = ZONE.waterTop + top + row * pitch;
      const own = shares[i];
      const from = calm - LARGE.mast < ROCKS.bottom + 6 ? ROCKS.right + 6 : 2;
      const taken = own.reduce((sum, berth) => sum + widths[berth], 0);
      return { row, calm, own, from, taken, free: PIXEL_W - 2 - from - taken };
    });
    if (lanes.some(({ taken, free }) => taken > full * (taken + free))) continue;
    const places: Place[] = [];
    // Every other row lies half a berth further on, so that its masts stand in the gaps of the one behind.
    const left = Math.max(...lanes.map(({ from }) => from));
    const long = PIXEL_W - 4 - left;
    const slot = long / (Math.max(Math.floor(long / (AIRY * (LARGE.boat + GAP))), ...lanes.map(({ own }) => own.length)) + 0.5);
    for (const { row, calm, own, from, free } of lanes) {
      const isLoose = own.every((berth, i) => !i || (widths[berth] + widths[own[i - 1]]) / 2 <= slot);
      const spare = free / own.length;
      let x = from;
      for (const [i, berth] of own.entries()) {
        const width = widths[berth];
        places[berth] = { row, calm, from, middle: isLoose ? left + slot * (i + (row % 2 ? 1 : 0.5)) : x + (spare + width) / 2 };
        x += width + spare;
      }
    }
    return { places, pitch };
  }
}
