import { type RefObject, useEffect } from "react";

const FRAME_MS = 1000 / 30;

/** Draws at most 30 times a second, and never while hidden, to save battery. A new `draw` starts at once. */
export function useRenderLoop(
  canvasRef: RefObject<HTMLCanvasElement>,
  draw: (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void
) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let request: number;
    let drawnAt = 0;
    const loop = () => {
      const now = performance.now();
      if (!document.hidden && now - drawnAt >= FRAME_MS) {
        drawnAt = now;
        draw(ctx, canvas);
      }
      request = requestAnimationFrame(loop);
    };
    request = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(request);
  }, [canvasRef, draw]);
}
