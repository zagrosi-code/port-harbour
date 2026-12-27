import type { ExpectedPort } from "../../../src/expected";
import { isStill } from "../appearance";
import { stateOf } from "../state";
import type { Conn } from "../types";
import { emptyBerth, type EmptyBerth } from "./boards";
import { inACrowd, MAST_H } from "./crowd";
import { vesselKind } from "./fleet";
import { atLarge } from "./largeRows";
import { type LoadSteps, stepsOf } from "./load";
import { guestsOf, moor } from "./mooring";
import { SMALL_CASE } from "./plate";
import { GAP, shallowRows, sideBySide, spaceBetween } from "./rows";
import type { Building } from "./skyline";
import { LARGE, type Moored, type Size, SMALL, type Vessel } from "./vessel";
import { isUnclear } from "./words";

/** Whoever has a berth: a listener's vessel, or nobody yet */
export type Berth = Vessel | EmptyBerth;

/** Who needs a berth beside the ports of the houses, and what is known of them */
export interface Fleet {
  /** All listeners, also those whose program has no house */
  listenConns?: Conn[];
  /** The ports that the projects expect */
  expected?: readonly ExpectedPort[];
  /** The listeners that Docker names a container for */
  published?: ReadonlyMap<Conn, unknown>;
}

/** What a vessel shows of its listener, wherever it lies. `last` are the steps that its load was shown at before. */
export function vesselOf(conn: Conn, expected: readonly ExpectedPort[], isPublished?: boolean, last?: LoadSteps, clients = conn.clients) {
  const state = stateOf({ ...conn, clients }, expected);
  return {
    conn, clients, kind: vesselKind(conn, isPublished), load: conn.load && stepsOf(conn.load, last),
    // At an expected port the lamp of idle says that its own server is there.
    state: state === "idle" && isUnclear(expected) ? undefined : state,
    word: state === "taken" ? state : undefined
  };
}

/** Every listener's vessel and every empty berth, and where they are in this frame. The ones in front come last. */
export function placeVessels(
  buildings: Building[], clients: ReadonlyMap<Conn, number>, selectedKey: string | null, frame: number,
  { listenConns = [], expected = [], published }: Fleet = {}
): Berth[] {
  // They arrive in the order of the houses of their processes.
  const guests = guestsOf([...buildings.flatMap((b) => b.ports), ...listenConns], expected);
  const berths = moor(guests);
  const widthsOf = ({ boat, yacht }: Size) => berths.map(({ isWide }) => (isWide ? yacht : boat) + GAP);

  // Every vessel has its full size, as long as the rows have room for them.
  const shallow = shallowRows(berths.length);
  const layout = shallow ?? atLarge(widthsOf(LARGE));
  const size = shallow?.size ?? (layout ? LARGE : SMALL);
  const widths = widthsOf(size);
  const { places, pitch } = layout ?? sideBySide(widths) ?? inACrowd(widths);
  const { room, apart } = spaceBetween(places, widths);
  // Where the rows lie close together, vessels hide the hulls behind them, and the sea is calmer.
  const packed = size === SMALL && pitch < MAST_H;
  const swell = Math.min(1, (pitch - SMALL_CASE) / 4);
  const tight = size === LARGE && pitch < LARGE.hull + LARGE.plank + 14;

  const tick = isStill() ? 0 : frame;
  return berths.flatMap((own, berth): Berth[] => {
    const guest = guests.get(own.key);
    if (!guest) return [];
    const { conn } = guest;
    const { middle, calm } = places[berth];
    const width = widths[berth] - GAP;
    const cramped = packed || room[berth] < 0;
    const moored = { berth, width, size, tick, packed, cramped, tight, selected: own.key === selectedKey } satisfies Partial<Moored>;
    const home = { x: middle, y: calm - 5 };
    if (!conn) return [emptyBerth(moored, { ...guest, home }, calm, room[berth])];
    const { word, ...vessel } = vesselOf(conn, guest.expected, published?.has(conn), own.load, clients.get(conn));
    own.load = vessel.load;
    const yacht = vessel.kind === "forward";

    const reach = yacht ? (vessel.clients ? 18 : 0) : (vessel.clients ? 10 : 3);
    const drift = Math.min(Math.max(0, room[berth]), reach);
    const phase = (tick + berth * 47) * 0.01;
    const cx = Math.round(middle + Math.sin(phase) * drift);
    // A word hangs below its hull. Up and down with the waves, it would touch the boards in the row in front.
    const marked = word !== undefined && !packed;
    const y = calm + (marked ? 0 : Math.round(waveAt(cx, tick) * (vessel.clients ? 0.4 : 0.15) * swell));
    const x = cx - width / 2;
    return [{
      ...moored, ...vessel, x, y, mirrored: yacht && drift > 0 && Math.cos(phase) < 0,
      hit: {
        ...guest, word, x: x - 1, y: y - size.mast, w: width + 2, deck: y, home,
        h: size.mast + size.hull + (marked && !tight ? size.plank : 1),
        history: packed || marked ? 0 : Math.min(28, apart[berth] - 2)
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
