import { type MouseEvent, useRef } from "react";
import { PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";
import type { useView } from "./view";

/** A place in the scene, at whatever size the scene is shown. */
export interface Point {
  x: number;
  y: number;
}

type PlaceOnPage = Pick<MouseEvent, "clientX" | "clientY">;

/** Tells a drag, which moves the view, from a click, and follows where the mouse points. */
export function usePointer(
  { canvasRef, panX, panY, panTo }: ReturnType<typeof useView>,
  onClick: (point: Point) => void
) {
  const mouse = useRef<PlaceOnPage | null>(null);
  const movedAt = useRef(-Infinity);
  const drag = useRef({ active: false, moved: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });

  const pointAt = ({ clientX, clientY }: PlaceOnPage): Point | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: (clientX - rect.left) * (PIXEL_W / rect.width),
      y: (clientY - rect.top) * ((PIXEL_H - SKY_TOP) / rect.height) + SKY_TOP
    };
  };

  return {
    /** Where the mouse points now. The picture may have moved under it. */
    hover() {
      const point = mouse.current && pointAt(mouse.current);
      // Left of a narrow picture, whatever is about to drift in does not answer yet.
      return point && point.x >= 0 ? point : null;
    },
    /** Whether the mouse has moved over the harbour within the last second. */
    isMoving: () => performance.now() - movedAt.current < 1000,
    /** Leaves the word to the keyboard until the mouse moves again. */
    forget() {
      mouse.current = null;
    },
    /** As of this render. Pressing and letting go do not cause one. */
    dragging: drag.current.active,
    wrapperHandlers: {
      onMouseDown(e: MouseEvent) {
        if (e.button !== 0) return;
        drag.current = {
          active: true, moved: false, startX: e.clientX, startY: e.clientY, startPanX: panX, startPanY: panY
        };
      },
      onMouseUp() {
        drag.current.active = false;
      },
      onMouseMoveCapture(e: MouseEvent) {
        // The button may have been let go of where nothing here could hear it.
        if (!(e.buttons & 1)) drag.current.active = false;
        const { active, startX, startY, startPanX, startPanY } = drag.current;
        if (active) {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          // A hand is never perfectly still while it clicks.
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.current.moved = true;
          if (drag.current.moved) panTo(startPanX + dx, startPanY + dy);
        }
        mouse.current = { clientX: e.clientX, clientY: e.clientY };
        movedAt.current = performance.now();
      },
      onMouseLeave() {
        mouse.current = null;
      }
    },
    canvasHandlers: {
      onClick(e: MouseEvent) {
        const point = pointAt(e);
        if (!drag.current.moved && point) onClick(point);
      }
    }
  };
}
