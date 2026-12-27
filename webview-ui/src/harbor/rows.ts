import { PIXEL_W, ZONE } from "./palette";

/** The least water between two vessels */
export const GAP = 4;

/** Rows are filled in this order, every other one first, so that no vessel lies right in front of another. */
export const inTurn = (count: number) => Array.from({ length: count }, (_, row) => row).sort((a, b) => a % 2 - b % 2);

// Two rows lie before the town. Three reach from edge to edge of the harbour, and there the span is the
// one between the middles of the first boat and the last, which are half a berth from the ends.
const layouts = () => [
  { rows: inTurn(2), top: 16, pitch: 22, left: 8, span: PIXEL_W - 110, inset: 0 },
  { rows: inTurn(3), top: 16, pitch: 26, left: 19, span: PIXEL_W - 38, inset: 19 }
];
// How much of a row its berths may take, so that there is water left to drift on.
const FULL = 0.8;

// Beside the lighthouse, no mast may hide the rocks, the keeper or his parrot.
export const ROCKS = { right: 46, bottom: ZONE.waterTop + 7 };

/** Where a vessel lies when it does not drift. */
export interface Place {
  row: number;
  /** The height of its deck in calm water. */
  calm: number;
  /** Where its row begins. */
  from: number;
  middle: number;
}

/** Two or three rows of small vessels, spread by their widths. Undefined if there are more of them than that. */
export function sideBySide(widths: readonly number[]) {
  const total = widths.reduce((sum, width) => sum + width, 0);
  const layout = layouts().find(({ span, rows }) => total <= FULL * span * rows.length);
  if (!layout) return;
  const { rows, top, pitch, left, span, inset } = layout;
  let before = 0;
  const places = widths.map((width, berth): Place => {
    const middle = left + ((before + width / 2 - inset) / (total - 2 * inset)) * span;
    before += width;
    const row = rows[berth % rows.length];
    return {
      row, calm: ZONE.waterTop + top + row * pitch, from: 0,
      middle: Math.min(PIXEL_W - width / 2, Math.max(width / 2, middle))
    };
  });
  return { places, pitch };
}

/** The free water on both sides of every berth, and how far the middles of the nearest neighbours in its row are. */
export function spaceBetween(places: readonly Place[], widths: readonly number[]) {
  const room = places.map(({ middle, from }, i) => Math.min(middle - from, PIXEL_W - middle) - widths[i] / 2);
  const apart = places.map(() => Infinity);
  const latest = new Map<number, number>();
  for (const [i, { row, middle }] of places.entries()) {
    const other = latest.get(row);
    latest.set(row, i);
    if (other === undefined) continue;
    const distance = middle - places[other].middle;
    const water = distance - (widths[i] + widths[other]) / 2;
    for (const one of [i, other]) {
      apart[one] = Math.min(apart[one], distance);
      room[one] = Math.min(room[one], water / 2);
    }
  }
  return { room, apart };
}
