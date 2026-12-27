import { ROCKS } from "./crowd";
import type { Berth } from "./mooring";
import { PIXEL_W, ZONE } from "./palette";

// Berths are numbered across the rows in this order, so that no vessel lies right in front of another.
// Two rows lie before the town. Three reach from edge to edge of the harbour, and there the span is the
// one between the middles of the first boat and the last, which are half a berth from the ends.
const LAYOUTS = [
  { rows: [0, 1], top: 16, pitch: 22, left: 8, span: PIXEL_W - 110, inset: 0 },
  { rows: [0, 2, 1], top: 16, pitch: 26, left: 19, span: PIXEL_W - 38, inset: 19 }
];
// How much of a row its berths may take, so that there is water left to drift on.
const FULL = 0.8;
// How much room a berth of two rows has for its width, if the harbour is wide enough for that. So a few lie where the view
// opens, and stay where they are when one more is needed.
const AIRY = 1.4;

/** Where a vessel lies when it does not drift. */
export interface Place {
  row: number;
  /** The height of its deck in calm water. */
  calm: number;
  /** Where its row begins. */
  from: number;
  middle: number;
}

/** Two or three rows, spread by the widths of the vessels. Undefined if there are more of them than that. */
export function sideBySide(berths: readonly Berth[]) {
  const total = berths.reduce((sum, { width }) => sum + width, 0);
  const layout = LAYOUTS.find(({ span, rows }) => total <= FULL * span * rows.length);
  if (!layout) return;
  const { rows, top, pitch, left, inset } = layout;
  const span = Math.min(layout.span, total * AIRY);
  const start = Math.min(ROCKS.right, left + layout.span - span);
  let before = 0;
  const places = berths.map(({ width }, berth): Place => {
    const middle = start + ((before + width / 2 - inset) / (total - 2 * inset)) * span;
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
export function spaceBetween(places: Place[], berths: readonly Berth[]) {
  const room = places.map(({ middle, from }, i) => Math.min(middle - from, PIXEL_W - middle) - berths[i].width / 2);
  const apart = places.map(() => Infinity);
  const latest = new Map<number, number>();
  for (const [i, { row, middle }] of places.entries()) {
    const other = latest.get(row);
    latest.set(row, i);
    if (other === undefined) continue;
    const distance = middle - places[other].middle;
    const water = distance - (berths[i].width + berths[other].width) / 2;
    for (const one of [i, other]) {
      apart[one] = Math.min(apart[one], distance);
      room[one] = Math.min(room[one], water / 2);
    }
  }
  return { room, apart };
}
