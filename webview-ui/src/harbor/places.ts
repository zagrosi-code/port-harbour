import type { Point } from "./pointer";
import { FULL_H, PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";

// The scene was drawn 640 wide and 360 high. Whatever has a place of its own in it finds that again in a harbour of any size.

const DRAWN_W = 640;
/** The quay begins beside the lighthouse. */
const QUAY = 46;

/** As far across the water, or across the sky, as this column is in the scene that was drawn */
export const across = (column: number) => Math.round(column * PIXEL_W / DRAWN_W);

/** The same along the quay */
export const alongQuay = (column: number) => Math.round(QUAY + (column - QUAY) * (PIXEL_W - QUAY - 20) / (DRAWN_W - QUAY - 20));

/**
 * Where something is that crosses the whole of the picture again and again, from this far outside of it and at this speed in the
 * scene that was drawn. It takes as long in a harbour of any size, and so it meets all the others where it always met them.
 */
export function crossing(frame: number, speed: number, [before, behind]: [number, number]) {
  const [outside, drawnWay] = [before + behind, DRAWN_W + before + behind];
  return ((frame * speed) % drawnWay) * (PIXEL_W + outside) / drawnWay - before;
}

/** Who stands on the quay, from the left to the right, and at which column */
const STANDS = { fisherman: 70, jukebox: 90, lookout: 104, oldMan: 170, secondFisherman: 240, thirdFisherman: 380 };
/** So much room each of them has, or in a narrow harbour one would stand before the other. */
const ROOM = 14;

/** Where somebody or something stands on the quay */
export function standOf(who: keyof typeof STANDS): number {
  let x = 0;
  for (const [name, column] of Object.entries(STANDS)) {
    x = Math.max(alongQuay(column), x + ROOM);
    if (name === who) break;
  }
  return x;
}

/** So much of the width and of the height each drop is from the one before it. That spreads any number of them evenly over a window of any size. */
const APART: Point = { x: 0.7548776662, y: 0.569840291 };

/** The pixels of all the drops or flakes that fall through the whole of the window. A larger one has more of them. */
export function falling(count: number, frame: number, speed: Point): Point[] {
  const height = PIXEL_H - SKY_TOP;
  const placeOf = (i: number, side: "x" | "y", size: number) => Math.floor((i * APART[side] * size + frame * speed[side]) % size);
  return Array.from({ length: Math.round(count * PIXEL_W * height / (DRAWN_W * FULL_H)) }, (_, i) => ({
    x: placeOf(i, "x", PIXEL_W), y: SKY_TOP + placeOf(i, "y", height)
  }));
}
