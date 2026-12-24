import type { ShipHit } from "./vessel";

/** Something in the scenery that answers when it is pointed at. */
export interface ScenicHit {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its name, which nothing shows yet. */
  label: string;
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

/** What answers at this place: a vessel, the first where two overlap, or else the scenery. */
export function hitAt(ships: ShipHit[], x: number, y: number) {
  const contains = (hit: ShipHit | ScenicHit) =>
    x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h;
  const shipHit = ships.find(contains);
  if (shipHit) return { shipHit };
  // The most recently drawn scenic sprite is on top of overlapping scenery.
  for (let i = scenicHits.length - 1; i >= 0; i--) {
    if (contains(scenicHits[i])) return { scenic: scenicHits[i] };
  }
  return {};
}
