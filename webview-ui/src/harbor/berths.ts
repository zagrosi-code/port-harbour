import { type Conn, connKey } from "../types";
import { vesselKind } from "./fleet";
import { PIXEL_W, ZONE } from "./palette";
import type { Building } from "./skyline";
import type { Vessel } from "./vessel";

const YACHT_W = 54;
const BOAT_W = 34;
const GAP = 4;

// Berths are numbered across the rows in this order, so that no vessel lies right in front of another.
// Two rows lie before the town. Three reach from edge to edge of the harbour, and there the span is the
// one between the middles of the first boat and the last, which are half a berth from the ends.
const LAYOUTS = [
  { rows: [0, 1], top: 16, pitch: 22, left: 8, span: PIXEL_W - 110, inset: 0 },
  { rows: [0, 2, 1], top: 16, pitch: 26, left: 19, span: PIXEL_W - 38, inset: 19 }
];
// How much of a row its berths may take, so that there is water left to drift on.
const FULL = 0.8;

// More vessels than that share this much water, from near the quay down to where the Docker events pass.
const CROWD = { top: 8, depth: 78, rows: 4, mostRows: 12 };
// What a number of five digits needs between the left ends of two neighbours.
const NUMBER_W = 25;
// Up to this many berths, four rows have room for every number.
const LEGIBLE = 90;
// How far the vessels of a crowd may reach over the rows behind them before those need plates for their numbers.
const MAST_H = 20;
const PLATE_H = 7;
// Beside the lighthouse, no mast may hide the rocks, the keeper or his parrot.
const ROCKS = { right: 42, bottom: ZONE.waterTop + 7 };

/** Where a vessel lies when it does not drift. */
interface Place {
  row: number;
  /** The height of its deck in calm water. */
  calm: number;
  /** Where its row begins. */
  from: number;
  middle: number;
}

/** Who lies where, counted from the left. */
let berths: { key: string; width: number }[] = [];

const reducedMotion = typeof matchMedia === "function"
  ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;

/** Every listener's vessel, and where it is in this frame. The ones in front come last. */
export function placeVessels(
  buildings: Building[],
  listeners: Conn[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number
): Vessel[] {
  // They arrive in the order of the houses of their processes.
  const fleet = new Map([...buildings.flatMap((b) => b.ports), ...listeners].map((conn) => [connKey(conn), conn]));
  moor(fleet);

  const { places, pitch } = sideBySide() ?? inACrowd();
  const { room, apart } = spaceBetween(places);
  // Where the rows lie close together, vessels hide the hulls behind them, and the sea is calmer.
  const packed = pitch < MAST_H;
  const swell = Math.min(1, (pitch - PLATE_H) / 4);

  const tick = reducedMotion?.matches ? 0 : frame;
  return berths.flatMap(({ key, width: berthWidth }, berth): Vessel[] => {
    const conn = fleet.get(key);
    if (!conn) return [];
    const kind = vesselKind(conn);
    const yacht = kind === "forward";
    const traffic = clients.get(conn) ?? conn.clients;
    const reach = yacht ? (traffic ? 18 : 0) : (traffic ? 10 : 3);

    const { middle, calm } = places[berth];
    const drift = Math.min(Math.max(0, room[berth]), reach);
    const phase = (tick + berth * 47) * 0.01;
    const cx = Math.round(middle + Math.sin(phase) * drift);
    const y = calm + Math.round(waveAt(cx, tick) * (traffic ? 0.4 : 0.15) * swell);
    const width = berthWidth - GAP;
    const x = cx - width / 2;
    return [{
      conn, kind, berth, x, y, width, tick, clients: traffic, packed,
      mirrored: yacht && drift > 0 && Math.cos(phase) < 0,
      selected: key === selectedKey,
      hit: {
        key, x: x - 1, y: y - 18, w: width + 2, h: 26, deck: y, home: { x: middle, y: calm - 5 },
        history: packed ? 0 : Math.min(28, apart[berth] - 2), conn
      }
    }];
  }).sort((a, b) => places[a.berth].row - places[b.berth].row);
}

/** Two or three rows, spread by the widths of the vessels. Undefined if there are more of them than that. */
function sideBySide() {
  const total = berths.reduce((sum, { width }) => sum + width, 0);
  const layout = LAYOUTS.find(({ span, rows }) => total <= FULL * span * rows.length);
  if (!layout) return;
  const { rows, top, pitch, left, span, inset } = layout;
  let before = 0;
  const places = berths.map(({ width }, berth): Place => {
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

/** As many rows as the numbers need. The vessels may lie over one another, but each has its left end free, where its number is. */
function inACrowd() {
  let count = CROWD.rows;
  let crowd = rowsOf(count);
  while (crowd.step * count < NUMBER_W && count < CROWD.mostRows) crowd = rowsOf(++count);

  const { rows, open, step, pitch } = crowd;
  const places = berths.map(({ width }, berth): Place => {
    // Beside the rocks there are only the open rows.
    const after = berth - open.length;
    const row = after < 0 ? open[berth] : rows[after % count];
    const left = ROCKS.right + after * (after < 0 ? ROCKS.right / open.length : step);
    return { ...row, middle: left + width / 2 };
  });
  return { places, pitch };
}

/** This many rows for a crowd, every other one first, so that no vessel lies right in front of another. */
function rowsOf(count: number) {
  const pitch = CROWD.depth / (count - 1);
  const rows = Array.from({ length: count }, (_, row) => {
    const calm = ZONE.waterTop + CROWD.top + Math.round(row * pitch);
    return { row, calm, from: calm - MAST_H < ROCKS.bottom ? ROCKS.right : 0 };
  }).sort((a, b) => a.row % 2 - b.row % 2);
  const open = rows.filter(({ from }) => from === 0);
  // From one vessel to the next, whatever their rows
  const step = (PIXEL_W - YACHT_W - GAP - ROCKS.right) / (berths.length - 1 - open.length);
  return { rows, open, step, pitch };
}

/** The free water on both sides of every berth, and how far the middles of the nearest neighbours in its row are. */
function spaceBetween(places: Place[]) {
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

/** A listener keeps its berth for as long as it is there. Arrivals take the first one that is free. */
function moor(fleet: Map<string, Conn>) {
  // A harbour that is more than half empty is laid out again, and so is one that has room for every number again.
  if (fleet.size < berths.length / 2 || (fleet.size <= LEGIBLE && berths.length > LEGIBLE)) berths = [];
  const arrivals = new Set(fleet.keys());
  const free = [];
  for (const berth of berths) {
    if (fleet.has(berth.key)) arrivals.delete(berth.key);
    else free.push(berth);
  }
  for (const key of arrivals) {
    const berth = free.shift();
    if (berth) berth.key = key;
    else berths.push({ key, width: 0 });
  }
  for (const berth of berths) {
    const conn = fleet.get(berth.key);
    if (conn) berth.width = (vesselKind(conn) === "forward" ? YACHT_W : BOAT_W) + GAP;
  }
}

// Wave field: sum of 3 sines.
function waveAt(x: number, frame: number): number {
  return (
    Math.sin(x * 0.045 + frame * 0.06) * 3.0 +
    Math.sin(x * 0.11 - frame * 0.04) * 1.8 +
    Math.sin(x * 0.19 + frame * 0.09) * 0.8
  );
}
