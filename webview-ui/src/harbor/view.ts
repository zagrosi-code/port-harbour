import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FULL_H, NARROWEST, PIXEL_H, PIXEL_W, setHarbourSize, SKY_TOP, WIDEST, ZONE } from "./palette";
import type { Point } from "./pointer";
import { LARGE } from "./vessel";

/** A part of the scene, at whatever size the scene is shown. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Finds a part of the scene for as long as it is there. */
type Find = () => Area | undefined;

/** In a window that is higher than wide, the harbour is so wide. */
const NARROW_W = 280;

/** All ports lie in so many rows. */
const WATER_H = FULL_H - ZONE.waterTop;

const leastScale = (width: number) => Math.max(1, Math.ceil(width / WIDEST));

/**
 * How many pixels of the screen show one of the scene, before the user zooms. Always a whole number, so that all of them are
 * alike. On a dense screen none gets smaller than a pixel of the page, or nobody could read the ports, as long as all of them fit.
 * A window that is wider than the widest harbour gets a larger one, so that nothing shows beside it.
 */
function scaleFor(width: number, height: number, dpr: number) {
  const legible = Math.min(Math.ceil(dpr), Math.floor(width / NARROWEST), Math.floor(height / WATER_H));
  return Math.max(leastScale(width), legible, width < 1.25 * height ? Math.floor(width / NARROW_W) : Math.round(height / FULL_H));
}

/** Where the middle of the view belongs as long as all of the harbour is there. If its last pixels reach over the edge, the sky gives way. */
const WHOLE: Point = { x: 0, y: Infinity };

/**
 * How large the harbour is shown and which part of it. Unless the user zooms in, all of it fits into the wrapper. `closeUp` tells
 * what a closer look goes to, of all that is in view, and where that is from then on.
 */
export function useView(closeUp: (seen: Area) => Find) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** How many steps the scale is above the one that fits */
  const [zoom, setZoom] = useState(0);
  /** The lowest zoom that still changes the picture, -1 or 0, and the highest one that has room for the largest vessel and its word */
  const limits = useRef({ lowest: 0, highest: 4 });
  /**
   * How many pixels the screen has for one of the page, and the page for one of the scene, since browsers round the size of
   * the canvas. And how many steps have been taken closer. Without any, the whole harbour is in view.
   */
  const lens = useRef({ dpr: 1, scale: 1, steps: 0 });
  /** The whole picture on the page, and how many columns the harbour has */
  const [{ columns, ...size }, setShown] = useState({ width: 0, height: 0, columns: PIXEL_W });
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [isCovered, setCovered] = useState(false);
  /** The place in the scene that belongs into the middle of an enlarged view. The edges of the picture may keep it from getting there. */
  const middle = useRef<Point>({ x: 0, y: 0 });
  /**
   * What is kept in view: what somebody has chosen elsewhere, or as long as that is not there what a step closer went to. Nothing
   * is, once the picture has been moved by hand. And where it was in the last frame.
   */
  const kept = useRef<{ chosen?: Find | null; near?: Find; isByHand?: boolean; at?: Area }>({});
  const findKept = () => kept.current.chosen?.() ?? kept.current.near?.();
  /** Draws the picture. A canvas forgets it when it is given another size, and the browser would show it empty. */
  const redraw = useRef(() => {});

  /** The window may have changed since the last step. */
  const withinLimits = (zoom: number) => Math.min(limits.current.highest, Math.max(limits.current.lowest, zoom));

  /** How much room the wrapper has in one direction, and which part of the scene the picture shows there */
  const sideOf = (axis: "x" | "y") => {
    const { clientWidth = 0, clientHeight = 0 } = wrapperRef.current ?? {};
    return axis === "x" ? { room: clientWidth, first: 0, count: PIXEL_W } : { room: clientHeight, first: SKY_TOP, count: PIXEL_H - SKY_TOP };
  };

  /** Where the picture begins when that place is in the middle, as far as its edges allow */
  const offsetOf = (axis: "x" | "y") => {
    const { room, first, count } = sideOf(axis);
    const { dpr, scale, steps } = lens.current;
    return keepInside(room / 2 - ((steps > 0 ? middle.current : WHOLE)[axis] - first) * scale, count * scale, room, dpr);
  };

  /** Puts the picture where it belongs. What is kept in view goes into the middle, unless all of it is in view anyway. */
  const settle = () => {
    const { scale, steps } = lens.current;
    const area = steps > 0 ? findKept() : undefined;
    for (const [axis, long] of [["x", "w"], ["y", "h"]] as const) {
      if (!area) break;
      const { room, first } = sideOf(axis);
      const start = offsetOf(axis) + (area[axis] - first) * scale;
      if (start < 0 || start + area[long] * scale > room) middle.current = { ...middle.current, [axis]: area[axis] + area[long] / 2 };
    }
    setPanX(offsetOf("x"));
    setPanY(offsetOf("y"));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const fit = () => {
      setCovered(wrapper.clientWidth === 0);
      const dpr = window.devicePixelRatio || 1;
      const [across, down] = [wrapper.clientWidth * dpr, wrapper.clientHeight * dpr];
      const fitting = scaleFor(across, down, dpr);
      limits.current = {
        lowest: Math.max(-1, leastScale(across) - fitting),
        highest: Math.max(0, Math.min(4, Math.floor(Math.min(across / LARGE.yacht, down / (LARGE.mast + LARGE.hull + LARGE.plank))) - fitting))
      };
      const steps = withinLimits(zoom);
      const scale = fitting + steps;
      // Whoever steps back sees more of the harbour, and whoever steps closer a part of it.
      const smallest = Math.min(scale, fitting);
      setHarbourSize(Math.ceil(across / smallest), Math.ceil(down / smallest));
      const height = PIXEL_H - SKY_TOP;
      // A canvas that is given a size forgets its picture, even if the size is the same.
      if (canvas.width !== PIXEL_W) canvas.width = PIXEL_W;
      if (canvas.height !== height) canvas.height = height;
      lens.current = { dpr, scale: scale / dpr, steps };
      const shown = { width: PIXEL_W * scale / dpr, height: height * scale / dpr, columns: PIXEL_W };
      canvas.style.width = `${shown.width}px`;
      canvas.style.height = `${shown.height}px`;
      setShown((last) => last.width === shown.width && last.height === shown.height && last.columns === shown.columns ? last : shown);
      settle();
    };
    const refit = () => {
      flushSync(fit);
      redraw.current();
    };
    // Counted in pixels of the page, a window also has another size once the page is zoomed. Counted in those of the screen, it
    // has one on another screen. An observer counts in only one way.
    const [ofPage, ofScreen] = [new ResizeObserver(refit), new ResizeObserver(refit)];
    ofPage.observe(wrapper);
    try {
      ofScreen.observe(wrapper, { box: "device-pixel-content-box" });
    } catch {
      // Safari refuses to count those of the screen.
    }
    fit();
    return () => {
      ofPage.disconnect();
      ofScreen.disconnect();
    };
  }, [zoom]);

  /** Puts the top left corner here in the wrapper, as far as the edges allow. */
  const panTo = (x: number, y: number) => {
    const { dpr, scale } = lens.current;
    const seenAt = (axis: "x" | "y", offset: number) => {
      const { room, first, count } = sideOf(axis);
      return first + (room / 2 - keepInside(offset, count * scale, room, dpr)) / scale;
    };
    kept.current = { isByHand: true };
    middle.current = { x: seenAt("x", x), y: seenAt("y", y) };
    settle();
  };

  /** The part of the scene that is in view now, in whole pixels. */
  const seen = (): Area | undefined => {
    const canvas = canvasRef.current;
    if (!canvas || !wrapperRef.current) return;
    const along = (axis: "x" | "y", offset: string) => {
      const { room, first, count } = sideOf(axis);
      const { scale } = lens.current;
      const start = Math.max(0, Math.ceil(-parseFloat(offset) / scale));
      return [first + start, Math.min(count, Math.floor((room - parseFloat(offset)) / scale)) - start];
    };
    const [[x, w], [y, h]] = [along("x", canvas.style.left), along("y", canvas.style.top)];
    return { x, y, w, h };
  };

  return {
    wrapperRef,
    canvasRef,
    redraw,
    /** Whether the sidebar is as wide as the view, and leaves no room for the harbour. */
    isCovered,
    /** The size of the whole picture on the page. */
    size,
    /** How many columns of its own pixels the harbour has. */
    columns,
    panX,
    panY,
    panTo,
    /** Moves the view by eighths of what it shows. */
    panBy(right: number, down: number) {
      const wrapper = wrapperRef.current;
      if (wrapper) panTo(panX - right * wrapper.clientWidth / 8, panY - down * wrapper.clientHeight / 8);
    },
    seen,
    /** Keeps a part of the scene in view from the next frame on, at any size, until the picture is moved by hand. */
    follow(find: Find | null) {
      kept.current = { chosen: find };
    },
    /** Lets go of that part, and leaves the picture where it is. */
    letGo() {
      kept.current.chosen = null;
    },
    /** Within a frame, goes after what is kept in view if that has turned up elsewhere. */
    keepUp() {
      const { at } = kept.current;
      const area = findKept();
      kept.current.at = area;
      // The words that are drawn next need to know what is in view.
      if (area && (area.x !== at?.x || area.y !== at.y)) flushSync(settle);
    },
    /**
     * A step closer goes to what is kept in view, or else to a berth, which is kept in view from then on. Without any, the middle
     * of the lower edge stays where it is, and in a view that was moved by hand its own middle.
     */
    zoomBy(step: number) {
      const all = seen();
      const { steps } = lens.current;
      if (step > 0 && all && steps < limits.current.highest) {
        const { chosen, isByHand } = kept.current;
        if (!findKept() && (steps <= 0 || !isByHand)) kept.current = { chosen, near: closeUp(all) };
        if (steps <= 0) {
          const area = findKept();
          middle.current = area ? { x: area.x + area.w / 2, y: area.y + area.h / 2 } : { x: PIXEL_W / 2, y: Infinity };
        }
      }
      setZoom((z) => withinLimits(withinLimits(z) + step));
    },
    reset() {
      setZoom(0);
      panTo(0, -Infinity);
    }
  };
}

/**
 * Never moves an edge of the picture into the wrapper, which it always fills. It lies on whole pixels of the screen, or not
 * all of its own would be alike.
 */
function keepInside(offset: number, picture: number, wrapper: number, dpr: number) {
  return Math.min(0, Math.max(Math.ceil((wrapper - picture) * dpr), Math.round(offset * dpr)) / dpr);
}
