import type { ExpectedPort } from "../../../src/expected";
import { groupRows, isListener } from "../../../src/listeners";
import { isStill } from "../appearance";
import { berthKey, type Conn, connKey } from "../types";
import { boardOf, type EmptyBerth, PLANK_BOTTOM } from "./boards";
import { vesselKind } from "./fleet";
import { PIXEL_W, ZONE } from "./palette";
import type { Building } from "./skyline";
import type { ShipHit, Vessel } from "./vessel";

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

/** Whoever needs a berth: a listener, or an expected port without one. */
type Guest = Pick<ShipHit, "key" | "port" | "expected" | "conn">;

/** Who lies where, counted from the left, and which expected port the berth belongs to. */
let berths: { key: string; port?: number; width: number }[] = [];

/** Every listener's vessel and every empty berth, and where they are in this frame. The ones in front come last. */
export function placeVessels(
  buildings: Building[],
  listeners: Conn[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number,
  expected: readonly ExpectedPort[]
): (Vessel | EmptyBerth)[] {
  // They arrive in the order of the houses of their processes.
  const guests = guestsOf([...buildings.flatMap((b) => b.ports), ...listeners], expected);
  moor(guests);

  const { places, pitch } = sideBySide() ?? inACrowd();
  const { room, apart } = spaceBetween(places);
  // Where the rows lie close together, vessels hide the hulls behind them, and the sea is calmer.
  const packed = pitch < MAST_H;
  const swell = Math.min(1, (pitch - PLATE_H) / 4);

  const tick = isStill() ? 0 : frame;
  return berths.flatMap(({ key, width: berthWidth }, berth): (Vessel | EmptyBerth)[] => {
    const guest = guests.get(key);
    if (!guest) return [];
    const { port, conn } = guest;
    const { middle, calm } = places[berth];
    const width = berthWidth - GAP;
    const cramped = packed || room[berth] < 0;
    const moored = { berth, width, tick, packed, cramped, selected: key === selectedKey };
    const home = { x: middle, y: calm - 5 };
    if (!conn) {
      // What stands in the water does not drift. A yacht may have left more room than it needs.
      const spare = cramped ? 0 : (width - BOAT_W) / 2;
      const x = Math.round(middle) - width / 2 + spare;
      const board = boardOf(port, guest.expected, BOAT_W, cramped ? undefined : room[berth] + spare);
      const around = cramped
        ? { x: x + board.x, y: calm + board.y, w: board.w, h: board.h, deck: calm }
        : { x: x + board.x - 1, y: calm - 18, w: board.w + 2, h: 26, deck: calm + board.y + 2 };
      return [{ ...moored, kind: "empty", x, y: calm, board, hit: { ...guest, ...around, home, history: 0 } }];
    }
    const kind = vesselKind(conn);
    const yacht = kind === "forward";
    const traffic = clients.get(conn) ?? conn.clients;
    const reach = yacht ? (traffic ? 18 : 0) : (traffic ? 10 : 3);

    const drift = Math.min(Math.max(0, room[berth]), reach);
    const phase = (tick + berth * 47) * 0.01;
    const cx = Math.round(middle + Math.sin(phase) * drift);
    const taken = guest.expected.some(({ now }) => now?.is === "taken");
    // A word hangs below its hull. Up and down with the waves, it would touch the boards in the row in front.
    const marked = taken && !packed;
    const y = calm + (marked ? 0 : Math.round(waveAt(cx, tick) * (traffic ? 0.4 : 0.15) * swell));
    const x = cx - width / 2;
    return [{
      ...moored, conn, kind, x, y, clients: traffic, taken,
      mirrored: yacht && drift > 0 && Math.cos(phase) < 0,
      hit: {
        ...guest, x: x - 1, y: y - 18, w: width + 2, h: 18 + (marked ? PLANK_BOTTOM : 8), deck: y, home,
        history: packed || taken ? 0 : Math.min(28, apart[berth] - 2)
      }
    }];
  }).sort((a, b) => places[a.berth].row - places[b.berth].row);
}

/** By their keys. The listeners come first. */
function guestsOf(listeners: Conn[], ports: readonly ExpectedPort[]): ReadonlyMap<string, Guest> {
  const waiting = groupRows(ports, ({ port }) => port);
  const guests = listeners.map((conn): Guest => ({
    key: connKey(conn), port: conn.port, expected: (isListener(conn) && waiting.get(conn.port)) || [], conn
  }));
  for (const { port, expected } of guests) if (expected.length) waiting.delete(port);
  for (const [port, expected] of waiting) guests.push({ key: berthKey(port), port, expected });
  return new Map(guests.map((guest) => [guest.key, guest]));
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

/**
 * A listener keeps its berth for as long as it is there. The berth of an expected port passes from its server to the next
 * one, and waits for it empty. All other arrivals take the first one that is free.
 */
function moor(guests: ReadonlyMap<string, Guest>) {
  // A harbour that is more than half empty is laid out again, and so is one that has room for every number again.
  if (guests.size < berths.length / 2 || (guests.size <= LEGIBLE && berths.length > LEGIBLE)) berths = [];
  const arrivals = new Map(guests);
  const free = berths.filter(({ key }) => !arrivals.delete(key));
  for (const { key, port, expected } of arrivals.values()) {
    const own = expected.length ? free.findIndex((berth) => berth.port === port) : -1;
    if (own < 0) continue;
    free.splice(own, 1)[0].key = key;
    arrivals.delete(key);
  }
  for (const key of arrivals.keys()) {
    const berth = free.shift();
    if (berth) berth.key = key;
    else berths.push({ key, width: 0 });
  }
  // Of several servers at one expected port, the one that lies in its berth leaves that empty.
  const own = new Map<number, string>();
  for (const { key, port } of berths) {
    const guest = guests.get(key);
    if (guest?.expected.length && (port === guest.port || !own.has(guest.port))) own.set(guest.port, key);
  }
  for (const berth of berths) {
    const guest = guests.get(berth.key);
    berth.port = guest && own.get(guest.port) === berth.key ? guest.port : undefined;
    // An empty berth stays as wide as it was, or all others would move.
    if (guest?.conn || !berth.width) berth.width = (guest?.conn && vesselKind(guest.conn) === "forward" ? YACHT_W : BOAT_W) + GAP;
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
