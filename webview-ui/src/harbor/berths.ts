import { type Conn, connKey } from "../types";
import { vesselKind } from "./fleet";
import { PIXEL_W, ZONE } from "./palette";
import type { Building } from "./skyline";
import type { Vessel } from "./vessel";

const YACHT_W = 54;
const BOAT_W = 34;
const GAP = 4;

// Berths are numbered across the rows in this order, so that no vessel lies right in front of another.
// Two rows lie before the town. More reach from edge to edge of the harbour, and there the span is the
// one between the middles of the first boat and the last, which are half a berth from the ends. Four begin
// nearer the quay, because the Docker events pass below them.
const LAYOUTS = [
  { rows: [0, 1], top: 16, pitch: 22, left: 8, span: PIXEL_W - 110, inset: 0 },
  { rows: [0, 2, 1], top: 16, pitch: 26, left: 19, span: PIXEL_W - 38, inset: 19 },
  { rows: [0, 2, 1, 3], top: 8, pitch: 26, left: 19, span: PIXEL_W - 38, inset: 19 }
];
// How much of a row its berths may take, so that there is water left to drift on.
const FULL = 0.8;
// Up to this many berths, a number of five digits fits between the left ends of any two neighbours.
const LEGIBLE = 94;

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

  const total = berths.reduce((sum, { width }) => sum + width, 0);
  const { rows, top, pitch, left, span, inset } =
    LAYOUTS.find((layout) => total <= FULL * layout.span * layout.rows.length) ?? LAYOUTS[2];
  const rowOf = (berth: number) => rows[berth % rows.length];
  const crowded = total > span * rows.length;
  let before = 0;
  const middles = berths.map(({ width }, berth) => {
    // In a crowd they lie over one another, and each has its left end free, where the number is.
    if (crowded) return width / 2 + (berth / (berths.length - 1)) * (PIXEL_W - YACHT_W - GAP);
    const middle = left + ((before + width / 2 - inset) / (total - 2 * inset)) * span;
    before += width;
    return Math.min(PIXEL_W - width / 2, Math.max(width / 2, middle));
  });

  const tick = reducedMotion?.matches ? 0 : frame;
  return berths.flatMap(({ key, width: berthWidth }, berth): Vessel[] => {
    const conn = fleet.get(key);
    if (!conn) return [];
    const kind = vesselKind(conn);
    const yacht = kind === "forward";
    const traffic = clients.get(conn) ?? conn.clients;
    const reach = yacht ? (traffic ? 18 : 0) : (traffic ? 10 : 3);

    const middle = middles[berth];
    const beside = [berth - rows.length, berth + rows.length].filter((other) => berths[other])
      .map((other) => (Math.abs(middles[other] - middle) - (berthWidth + berths[other].width) / 2) / 2);
    const room = Math.max(0, Math.min(middle - berthWidth / 2, PIXEL_W - middle - berthWidth / 2, ...beside));
    const drift = Math.min(room, reach);
    const phase = (tick + berth * 47) * 0.01;
    const cx = Math.round(middle + Math.sin(phase) * drift);
    const calm = ZONE.waterTop + top + rowOf(berth) * pitch;
    const y = calm + Math.round(waveAt(cx, tick) * (traffic ? 0.4 : 0.15));
    const width = berthWidth - GAP;
    const x = cx - width / 2;
    return [{
      conn, kind, berth, x, y, width, tick, clients: traffic,
      mirrored: yacht && drift > 0 && Math.cos(phase) < 0,
      selected: key === selectedKey,
      hit: { key, x: x - 1, y: y - 18, w: width + 2, h: 26, deck: y, home: { x: middle, y: calm - 5 }, conn }
    }];
  }).sort((a, b) => rowOf(a.berth) - rowOf(b.berth));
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
