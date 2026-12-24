import { type Conn, connKey } from "../types";
import { PIXEL_W, ZONE } from "./palette";
import type { Building } from "./skyline";
import type { Vessel, VesselType } from "./vessel";
import { isForwardListener } from "./yacht";

const boatSlots = 6;

// How far a vessel rides the waves at anchor and under way, and the room it takes around its deck.
const HANDLING: Record<VesselType, { anchored: number; sailing: number; above: number; beside: number; height: number }> = {
  trawler: { anchored: 0.25, sailing: 0.85, above: 17, beside: 2, height: 25 },
  sailboat: { anchored: 0.3, sailing: 1, above: 17, beside: 1, height: 22 },
  motorboat: { anchored: 0.2, sailing: 0.8, above: 10, beside: 1, height: 14 },
  tanker: { anchored: 0.2, sailing: 0.7, above: 9, beside: 1, height: 15 },
  yacht: { anchored: 0.15, sailing: 0.5, above: 18, beside: 2, height: 30 }
};

const reducedMotion = typeof matchMedia === "function"
  ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;

/** Which listeners have a vessel, and where each of them is in this frame. */
export function placeVessels(
  buildings: Building[],
  listeners: Conn[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number
): Vessel[] {
  const fleet = chooseListeners(buildings, listeners, selectedKey);
  const slotW = (PIXEL_W - 110) / fleet.length;
  return fleet.map((conn, berth) => {
    const type = vesselTypeFor(conn);
    const yacht = type === "yacht";
    const traffic = clients.get(conn) ?? conn.clients ?? 0;
    const cruising = traffic > 0;
    const tick = yacht && reducedMotion?.matches ? 0 : frame;
    const phase = (tick + berth * 47) * 0.01;
    const drift = cruising ? (yacht ? 18 : 10) : (yacht ? 0 : 3);
    const cx = Math.floor(8 + slotW * (berth + 0.5) + Math.sin(phase) * drift);
    const cy = ZONE.waterTop + (berth % 2 === 0 ? 16 : 38);

    const { anchored, sailing, above, beside, height } = HANDLING[type];
    const bob = waveAt(cx, tick) * (cruising ? sailing : anchored);
    const width = widthOf(type, traffic);
    const x = cx - Math.floor(width / 2);
    const y = yacht ? cy + (cruising ? 7 : 0) + Math.round(bob) : cy + bob;
    const key = connKey(conn);
    return {
      conn, type, berth, cx, cy, x, y, width, tick, clients: traffic,
      facingRight: !cruising || Math.cos(phase) >= 0,
      selected: key === selectedKey,
      hit: { key, x: x - 1, y: y - above, w: width + beside, h: height, conn }
    };
  });
}

function chooseListeners(buildings: Building[], listeners: Conn[], selectedKey: string | null): Conn[] {
  const boats: Conn[] = [];
  const keys = new Set<string>();
  function add(conn: Conn) {
    const key = connKey(conn);
    if (!keys.has(key)) {
      keys.add(key);
      boats.push(conn);
    }
  }

  // A process can own several independent forwards. Ordinary ships still
  // represent a process, in the skyline's original order.
  for (const conn of listeners) {
    if (isForwardListener(conn)) add(conn);
    if (boats.length === boatSlots) break;
  }
  for (const building of buildings) {
    if (boats.length === boatSlots) break;
    const representative = building.ports.find(conn => !isForwardListener(conn));
    if (representative) add(representative);
  }
  if (selectedKey && !keys.has(selectedKey)) {
    const selected = listeners.find(conn => connKey(conn) === selectedKey);
    if (selected) {
      if (boats.length === boatSlots) boats.pop();
      boats.push(selected);
    }
  }
  return boats;
}

function vesselTypeFor(conn: Conn): VesselType {
  if (isForwardListener(conn)) return "yacht";
  if (conn.port < 1024) return "tanker";
  if (conn.port < 5000) return "trawler";
  if (conn.port < 49152) return "sailboat";
  return "motorboat";
}

/** Most vessels grow with their clients. */
function widthOf(type: VesselType, clients: number): number {
  if (type === "yacht") return 54;
  if (type === "sailboat") return 28;
  const width = 28 + Math.min(clients, 4) * 2;
  if (type === "tanker") return width + 6;
  return type === "trawler" ? Math.max(width, 30) : width;
}

// Wave field: sum of 3 sines. Used both for visual waves and ship bob.
function waveAt(x: number, frame: number): number {
  return (
    Math.sin(x * 0.045 + frame * 0.06) * 3.0 +
    Math.sin(x * 0.11 - frame * 0.04) * 1.8 +
    Math.sin(x * 0.19 + frame * 0.09) * 0.8
  );
}
