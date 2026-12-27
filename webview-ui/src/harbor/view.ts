import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FULL_H, NARROWEST, PIXEL_H, PIXEL_W, setHarbourSize, SKY_TOP, WIDEST } from "./palette";

/** A part of the scene, at whatever size the scene is shown. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** In a window that is higher than wide, the harbour is so wide. */
const NARROW_W = 280;

const leastScale = (width: number) => Math.max(1, Math.ceil(width / WIDEST));

/**
 * How many pixels of the screen show one of the scene, before the user zooms. Always a whole number, so that all of them are
 * alike. On a dense screen none gets smaller than a pixel of the page, or nobody could read the ports, as long as the harbour fits.
 * A window that is wider than the widest harbour gets a larger one, so that nothing shows beside it.
 */
function scaleFor(width: number, height: number, dpr: number) {
  const legible = Math.min(Math.round(dpr), Math.floor(width / NARROWEST));
  return Math.max(leastScale(width), legible, width < 1.25 * height ? Math.floor(width / NARROW_W) : Math.round(height / FULL_H));
}

/** How large the harbour is shown and which part of it. Unless the user zooms in, all of it fits into the wrapper. */
export function useView() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** How many steps the scale is above the one that fits */
  const [zoom, setZoom] = useState(0);
  /** The lowest zoom that still changes the picture, -1 or 0 */
  const lowest = useRef(0);
  /** The zoom of the picture as it was last fitted */
  const fittedAt = useRef(zoom);
  /** How many pixels the screen has for one of the page, and the page for one of the scene. The size of the canvas does not tell, since browsers round it. */
  const lens = useRef({ dpr: 1, scale: 1 });
  /** The whole picture on the page, and how many columns the harbour has */
  const [{ columns, ...size }, setShown] = useState({ width: 0, height: 0, columns: PIXEL_W });
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [isCovered, setCovered] = useState(false);
  /** What is kept in view, and where it was in the last frame. */
  const followed = useRef<{ find: () => Area | undefined; at?: Area } | null>(null);

  /** Brings what is followed into view if it is not, and keeps the picture from leaving the wrapper. */
  const settle = () => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const area = followed.current?.find();
    const { dpr, scale } = lens.current;
    const along = (side: number, room: number, from = 0, long = 0) => (offset: number) =>
      keepInside(area ? reveal(offset, from * scale, long * scale, room) : offset, side * scale, room, dpr);
    setPanX(along(PIXEL_W, wrapper.clientWidth, area?.x, area?.w));
    setPanY(along(PIXEL_H - SKY_TOP, wrapper.clientHeight, area && area.y - SKY_TOP, area?.h));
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
      const scale = Math.max(leastScale(across), fitting + zoom);
      lowest.current = Math.max(-1, leastScale(across) - fitting);
      // Whoever steps back sees more of the harbour, and whoever steps closer a part of it.
      const smallest = Math.min(scale, fitting);
      setHarbourSize(Math.ceil(across / smallest), Math.ceil(down / smallest));
      const height = PIXEL_H - SKY_TOP;
      // A canvas that is given a size forgets its picture, even if the size is the same.
      if (canvas.width !== PIXEL_W) canvas.width = PIXEL_W;
      if (canvas.height !== height) canvas.height = height;
      const before = lens.current.scale;
      lens.current = { dpr, scale: scale / dpr };
      if (zoom !== fittedAt.current) {
        fittedAt.current = zoom;
        // The middle of the lower edge stays where it is, because the vessels are there and not in the sky.
        const times = lens.current.scale / before;
        setPanX((x) => wrapper.clientWidth / 2 - (wrapper.clientWidth / 2 - x) * times);
        setPanY((y) => wrapper.clientHeight - (wrapper.clientHeight - y) * times);
      }
      // All of the harbour is there. If its last pixels reach over the edge, the sky gives way.
      if (zoom <= 0) setPanY(-Infinity);
      const shown = { width: PIXEL_W * scale / dpr, height: height * scale / dpr, columns: PIXEL_W };
      canvas.style.width = `${shown.width}px`;
      canvas.style.height = `${shown.height}px`;
      setShown((last) => last.width === shown.width && last.height === shown.height && last.columns === shown.columns ? last : shown);
      settle();
    };
    const observer = new ResizeObserver(fit);
    // Counted in pixels of the screen, a window has another size when it moves to another screen.
    observer.observe(wrapper, { box: "device-pixel-content-box" });
    fit();
    return () => observer.disconnect();
  }, [zoom]);

  /** Puts the top left corner here in the wrapper, as far as the edges allow. */
  const panTo = (x: number, y: number) => {
    followed.current = null;
    setPanX(x);
    setPanY(y);
    settle();
  };

  return {
    wrapperRef,
    canvasRef,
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
    /** The part of the scene that is in view now, in whole pixels. */
    seen(): Area | undefined {
      const canvas = canvasRef.current;
      const wrapper = wrapperRef.current;
      if (!canvas || !wrapper) return;
      const { scale } = lens.current;
      const [x, w] = seenOf(PIXEL_W, scale, parseFloat(canvas.style.left), wrapper.clientWidth);
      const [y, h] = seenOf(PIXEL_H - SKY_TOP, scale, parseFloat(canvas.style.top), wrapper.clientHeight);
      return { x, y: y + SKY_TOP, w, h };
    },
    /** Keeps a part of the scene in view from the next frame on, at any size, until the picture is moved by hand. */
    follow(find: (() => Area | undefined) | null) {
      followed.current = find && { find };
    },
    /** Within a frame, goes after what is followed if that has turned up elsewhere. */
    keepUp() {
      const target = followed.current;
      if (!target) return;
      const { at } = target;
      const area = target.find();
      target.at = area;
      // The words that are drawn next need to know what is in view.
      if (area && (area.x !== at?.x || area.y !== at.y)) flushSync(settle);
    },
    zoomBy(step: number) {
      setZoom((z) => Math.min(4, Math.max(lowest.current, z + step)));
    },
    reset() {
      setZoom(0);
      panTo(0, -Infinity);
    }
  };
}

/** Leaves the picture where it is if this part can be seen in full, and otherwise puts the part in the middle. */
function reveal(offset: number, start: number, size: number, wrapper: number) {
  const inView = offset + start >= 0 && offset + start + size <= wrapper;
  return inView ? offset : (wrapper - size) / 2 - start;
}

/** Where the visible part of a side of the scene starts, and how long it is. */
function seenOf(side: number, scale: number, offset: number, wrapper: number) {
  const start = Math.max(0, Math.ceil(-offset / scale));
  return [start, Math.min(side, Math.floor((wrapper - offset) / scale)) - start];
}

/**
 * Never moves an edge of the picture into the wrapper, which it always fills. It lies on whole pixels of the screen, or not
 * all of its own would be alike.
 */
function keepInside(offset: number, picture: number, wrapper: number, dpr: number) {
  return Math.min(0, Math.max(Math.ceil((wrapper - picture) * dpr), Math.round(offset * dpr)) / dpr);
}
