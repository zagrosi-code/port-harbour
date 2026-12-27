import type { ExpectedPort } from "../../../src/expected";
import { isStill } from "../appearance";
import type { Conn } from "../types";
import { emptyBerth, type EmptyBerth, PLANK_BOTTOM } from "./boards";
import { GAP, inACrowd, MAST_H, PLATE_H } from "./crowd";
import { vesselKind } from "./fleet";
import { guestsOf, moor } from "./mooring";
import { sideBySide, spaceBetween } from "./rows";
import type { Building } from "./skyline";
import type { Vessel } from "./vessel";

/** Every listener's vessel and every empty berth, and where they are in this frame. The ones in front come last. */
export function placeVessels(
  buildings: Building[],
  listeners: Conn[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number,
  expected: readonly ExpectedPort[],
  published: ReadonlyMap<Conn, unknown>
): (Vessel | EmptyBerth)[] {
  // They arrive in the order of the houses of their processes.
  const guests = guestsOf([...buildings.flatMap((b) => b.ports), ...listeners], expected);
  const berths = moor(guests);

  const { places, pitch } = sideBySide(berths) ?? inACrowd(berths);
  const { room, apart } = spaceBetween(places, berths);
  // Where the rows lie close together, vessels hide the hulls behind them, and the sea is calmer.
  const packed = pitch < MAST_H;
  const swell = Math.min(1, (pitch - PLATE_H) / 4);

  const tick = isStill() ? 0 : frame;
  return berths.flatMap(({ key, width: berthWidth }, berth): (Vessel | EmptyBerth)[] => {
    const guest = guests.get(key);
    if (!guest) return [];
    const { conn } = guest;
    const { middle, calm } = places[berth];
    const width = berthWidth - GAP;
    const cramped = packed || room[berth] < 0;
    const moored = { berth, width, tick, packed, cramped, selected: key === selectedKey };
    const home = { x: middle, y: calm - 5 };
    if (!conn) return [emptyBerth(moored, { ...guest, home }, calm, room[berth])];
    const kind = vesselKind(conn, published.has(conn));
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

// Wave field: sum of 3 sines.
function waveAt(x: number, frame: number): number {
  return (
    Math.sin(x * 0.045 + frame * 0.06) * 3.0 +
    Math.sin(x * 0.11 - frame * 0.04) * 1.8 +
    Math.sin(x * 0.19 + frame * 0.09) * 0.8
  );
}
