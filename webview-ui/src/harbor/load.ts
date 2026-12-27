import type { Load } from "../../../src/listeners";
import type { VesselKind } from "./fleet";
import type { Point } from "./pointer";
import { LARGE, type Pixel, type Size, type Vessel } from "./vessel";

// What a vessel shows of its server's load: how deep it lies for the memory, and how much it smokes for the processor. Of a
// container nobody can tell, so it lies as it is drawn.

/** The steps that a load has got to */
export interface LoadSteps {
  memory: number;
  processor: number;
}

/** Every half gigabyte takes a vessel lower. */
const MEMORY = [0.5e9, 1e9, 1.5e9, 2e9];
/** A quarter of a processor core, and a whole one */
const PROCESSOR = [25, 100];

/** How many of these edges a value has passed. One counts only when the value has gone a tenth beyond it, or no vessel at an edge would come to rest. */
export function stepOf(value: number, edges: readonly number[], last?: number) {
  // In tenths, because 1.1 times 25 is a little more than 27.5 to a computer.
  return edges.filter((edge, i) => 10 * value >= edge * (last === undefined ? 10 : i < last ? 9 : 11)).length;
}

export const stepsOf = ({ memory_bytes, cpu_percent = 0 }: Load, last?: LoadSteps): LoadSteps => ({
  memory: stepOf(memory_bytes, MEMORY, last?.memory),
  processor: stepOf(cpu_percent, PROCESSOR, last?.processor)
});

/**
 * How many rows deeper it lies than drawn. A light one shows its red bottom, and a heavy one has the water a third up its
 * hull. Those of a crowd have no room for red.
 */
export function draughtOf({ load, size }: Vessel) {
  return load ? (size === LARGE ? [-3, -1, 1, 3, 4] : [0, 0, 1, 1, 2])[load.memory] : 0;
}

/** Paints a vessel that lies so deep: the water takes the rest of its hull, but nothing that is on the water. */
export function sunk(pixel: Pixel, deep: number, { hull }: Size): Pixel {
  return (x, y, w, h, color) => {
    if (y >= hull) pixel(x, y, w, h, color);
    else if (y < hull - deep) pixel(x, y + deep, w, Math.min(h, hull - deep - y), color);
  };
}

/** Where smoke comes out: of a funnel or a pipe, or at the stern of whoever has none */
const OUTLETS: Record<VesselKind, Point> = {
  plain: { x: 20, y: -18 },
  frontend: { x: 47, y: 4 },
  api: { x: 31, y: -16 },
  database: { x: 42, y: -19 },
  container: { x: 43, y: -22 },
  forward: { x: 0, y: 4 },
  ghost: { x: 42, y: -8 }
};

/** How many puffs are in the air, how far they spread, and how thick they are */
const SMOKE = [
  { puffs: 0, spread: 3, strength: 0.75 },
  { puffs: 6, spread: 5, strength: 0.8 },
  { puffs: 10, spread: 8, strength: 0.95 }
];
/** Frames from the funnel until a puff has gone */
const DRIFT = 72;

/** The smoke of a large vessel. A ferry under way always has a little. */
export function drawSmoke(pixel: Pixel, { kind, load, clients, tick }: Vessel) {
  const { puffs, spread, strength } = SMOKE[load?.processor ?? 0];
  const count = puffs || (kind === "api" && clients ? 4 : 0);
  const { x, y } = OUTLETS[kind];
  // It blows away over the stern, which a yacht has on the left.
  const lee = kind === "forward" ? -1 : 1;
  for (let i = 0; i < count; i++) {
    const age = ((tick + i * DRIFT / count) % DRIFT) / DRIFT;
    const size = 2 + Math.round(age * spread);
    pixel(
      x + lee * Math.round(age * 4 * spread), y - Math.round(age * (2 * spread + 1)), size + 1, size,
      `rgba(226,222,214,${(strength * (1 - age)).toFixed(2)})`
    );
  }
}
