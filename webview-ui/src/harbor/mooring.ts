import type { ExpectedPort } from "../../../src/expected";
import { groupRows, isListener } from "../../../src/listeners";
import { berthKey, type Conn, connKey } from "../types";
import { GAP, LEGIBLE, YACHT_W } from "./crowd";
import { vesselKind } from "./fleet";
import { BOAT_W, type ShipHit } from "./vessel";

/** Whoever needs a berth: a listener, or an expected port without one. */
export type Guest = Pick<ShipHit, "key" | "port" | "expected" | "conn">;

export interface Berth {
  key: string;
  port?: number;
  width: number;
}

/** Who lies where, counted from the left, and which expected port the berth belongs to. */
let berths: Berth[] = [];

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
export function moor(guests: ReadonlyMap<string, Guest>): readonly Berth[] {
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
  return berths;
}
