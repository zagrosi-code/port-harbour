import type { ExpectedPort } from "../../../src/expected";
import { groupRows, isListener } from "../../../src/listeners";
import { berthKey, type Conn, connKey } from "../types";
import { legible } from "./crowd";
import { vesselKind } from "./fleet";
import type { LoadSteps } from "./load";
import { shallowCapacity } from "./rows";
import type { ShipHit } from "./vessel";

/** Whoever needs a berth: a listener, or an expected port without one. */
export type Guest = Pick<ShipHit, "key" | "port" | "expected" | "conn">;

interface Mooring {
  key: string;
  /** Which expected port the berth belongs to */
  port?: number;
  /** Whether it has room for a yacht */
  isWide: boolean;
  /** The steps that the load of whoever lies there was last shown at */
  load?: LoadSteps;
}

/** Who lies where, counted from the left */
let berths: Mooring[] = [];

/** Which berth somebody has, and the steps that its load was last shown at */
export function berthOf(guest: string) {
  const berth = berths.findIndex(({ key }) => key === guest);
  return berth < 0 ? undefined : { berth, load: berths[berth].load };
}

/** By their keys. The listeners come first. */
export function guestsOf(listeners: Conn[], ports: readonly ExpectedPort[]): ReadonlyMap<string, Guest> {
  const waiting = groupRows(ports, ({ port }) => port);
  const guests = listeners.map((conn): Guest => ({
    key: connKey(conn), port: conn.port, expected: (isListener(conn) && waiting.get(conn.port)) || [], conn
  }));
  for (const { port, expected } of guests) if (expected.length) waiting.delete(port);
  for (const [port, expected] of waiting) guests.push({ key: berthKey(port), port, expected });
  return new Map(guests.map((guest) => [guest.key, guest]));
}

/**
 * A listener keeps its berth for as long as it is there. The berth of an expected port passes from its server to the next
 * one, and waits for it empty. All other arrivals take the first one that is free.
 */
export function moor(guests: ReadonlyMap<string, Guest>): readonly Mooring[] {
  // A harbour that is more than half empty is laid out again, and so is one that has room for every number again.
  const fitAgain = (room: number) => guests.size <= room && room < berths.length;
  if (guests.size < berths.length / 2 || fitAgain(legible()) || fitAgain(shallowCapacity())) berths = [];
  const arrivals = new Map(guests);
  const free = berths.filter(({ key }) => !arrivals.delete(key));
  for (const { key, port, expected } of arrivals.values()) {
    const own = expected.length ? free.findIndex((berth) => berth.port === port) : -1;
    if (own < 0) continue;
    Object.assign(free.splice(own, 1)[0], { key, load: undefined });
    arrivals.delete(key);
  }
  for (const key of arrivals.keys()) {
    const berth = free.shift();
    if (berth) Object.assign(berth, { key, load: undefined });
    else berths.push({ key, isWide: false });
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
    if (guest?.conn) berth.isWide = vesselKind(guest.conn) === "forward";
  }
  return berths;
}
