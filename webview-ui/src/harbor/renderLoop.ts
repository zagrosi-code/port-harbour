import { type MutableRefObject, type RefObject, useEffect, useRef } from "react";

const FRAME_MS = 1000 / 30;

/** While nobody attends to the harbour, only one frame in so many is drawn. */
const UNATTENDED = 4;

/** Draws the frame that is so many steps after the last one. */
type Draw = (ctx: CanvasRenderingContext2D, steps: number) => void;

/**
 * Draws at most 30 times a second, less often without the keyboard or a mouse that moves, and never while hidden or without
 * any height, to save battery. A new `draw` starts at once, and so does a canvas that has lost its picture to a new size, or
 * was moved sideways, since some of what is drawn on it stays where it is in the view. Whoever changes its size calls `redraw`.
 */
export function useRenderLoop(
  { canvasRef, redraw }: { canvasRef: RefObject<HTMLCanvasElement>; redraw: MutableRefObject<() => void> },
  draw: Draw, isPointedAt: () => boolean
) {
  const progress = useRef({ countedAt: 0, steps: 0, width: 0, height: 0, left: "" });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let request: number;
    let isNew = true;
    const drawIfDue = () => {
      const { width, height, style: { left } } = canvas;
      const last = progress.current;
      // It may have its old size again by the time that it can be seen.
      isNew ||= width !== last.width || height !== last.height || left !== last.left;
      if (document.hidden || !height) return;
      const now = performance.now();
      if (now - last.countedAt >= FRAME_MS) {
        last.countedAt = now;
        last.steps += 1;
      }
      const isDue = last.steps >= (document.hasFocus() || isPointedAt() ? 1 : UNATTENDED);
      if (!isDue && !isNew) return;
      isNew = false;
      draw(ctx, last.steps);
      progress.current = { countedAt: last.countedAt, steps: 0, width, height, left };
    };
    redraw.current = drawIfDue;
    const loop = () => {
      // Asked for first: drawing can move the view, and so let React end this loop for a new one.
      request = requestAnimationFrame(loop);
      drawIfDue();
    };
    request = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(request);
  }, [canvasRef, redraw, draw]);
}
