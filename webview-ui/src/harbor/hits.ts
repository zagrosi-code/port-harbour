import type { ShipHit } from "./vessel";
import type { Area } from "./view";

/** Something in the scenery that answers when it is pointed at. */
export interface ScenicHit {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  lines: string[];
}

let scenicHits: ScenicHit[] = [];

/** Starts a frame. Between frames, the scenery of the last one can be pointed at. */
export function clearScenicHits() {
  scenicHits = [];
}

export function addScenicHit(hit: ScenicHit) {
  scenicHits.push(hit);
}

/** Everything in the scenery that answers, as of the last frame. */
export function allScenicHits(): readonly ScenicHit[] {
  return scenicHits;
}

/** What answers at this place: a vessel, or else the scenery. Where two overlap, the one on top does. */
export function hitAt(ships: ShipHit[], x: number, y: number) {
  const isHere = (sign: Area) => x >= sign.x && x < sign.x + sign.w && y >= sign.y && y < sign.y + sign.h;
  // Masts reach over the hulls behind them, but hide next to nothing.
  const shipHit = ships.filter(({ signs }) => signs.some(isHere)).at(-1) ?? topmost(ships.filter(({ deck }) => y >= deck), x, y) ?? topmost(ships, x, y);
  return shipHit ? { shipHit } : { scenic: topmost(scenicHits, x, y) };
}

/** The last one drawn at this place. */
function topmost<Hit extends ShipHit | ScenicHit>(hits: Hit[], x: number, y: number): Hit | undefined {
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i];
    if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) return hit;
  }
}
