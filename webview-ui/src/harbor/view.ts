import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PIXEL_H, PIXEL_W } from "./palette";

/** A part of the scene, at whatever size the scene is shown. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How large the harbour is shown and which part of it. At a zoom of 1 it fills the height of the wrapper. */
export function useView() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [isCovered, setCovered] = useState(false);
  /** What is kept in view, and where it was in the last frame. */
  const followed = useRef<{ find: () => Area | undefined; at?: Area } | null>(null);

  /** Brings what is followed into view if it is not, and keeps the picture from leaving the wrapper. */
  const settle = () => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const area = followed.current?.find();
    const scale = canvas.clientWidth / PIXEL_W;
    setPanX((x) => {
      const shown = area ? reveal(x, area.x * scale, area.w * scale, wrapper.clientWidth) : x;
      return keepInside(shown, canvas.clientWidth, wrapper.clientWidth);
    });
    setPanY((y) => {
      const shown = area ? reveal(y, area.y * scale, area.h * scale, wrapper.clientHeight) : y;
      return keepInside(shown, canvas.clientHeight, wrapper.clientHeight);
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const fit = () => {
      setCovered(wrapper.clientWidth === 0);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const height = wrapper.clientHeight * zoom;
      const width = height * (PIXEL_W / PIXEL_H);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      // A canvas that is given a size forgets its picture, even if the size is the same.
      const [columns, rows] = [Math.floor(width * dpr), Math.floor(height * dpr)];
      if (canvas.width !== columns) canvas.width = columns;
      if (canvas.height !== rows) canvas.height = rows;
      settle();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(wrapper);
    fit();
    return () => observer.disconnect();
  }, [zoom]);

  /** Puts the top left corner here in the wrapper, as far as the edges allow. A picture that fits is centred. */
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
    zoom,
    panX,
    panY,
    panTo,
    /** Moves the view by eighths of what it shows. */
    panBy(right: number, down: number) {
      const wrapper = wrapperRef.current;
      if (wrapper) panTo(panX - right * wrapper.clientWidth / 8, panY - down * wrapper.clientHeight / 8);
    },
    /** The part of the scene that is in view now, in whole pixels. As many of the page as something covers at its right do not count. */
    seen(covered = 0): Area | undefined {
      const canvas = canvasRef.current;
      const wrapper = wrapperRef.current;
      if (!canvas || !wrapper) return;
      const scale = canvas.clientWidth / PIXEL_W;
      const [x, w] = seenOf(PIXEL_W, scale, parseFloat(canvas.style.left), wrapper.clientWidth - covered);
      const [y, h] = seenOf(PIXEL_H, scale, parseFloat(canvas.style.top), wrapper.clientHeight);
      return { x, y, w, h };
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
      setZoom((z) => Math.min(3, Math.max(0.5, z + step)));
    },
    reset() {
      setZoom(1);
      panTo(0, 0);
    }
  };
}

/** Leaves the picture where it is if this part can be seen in full, and otherwise puts the part in the middle. */
function reveal(offset: number, start: number, size: number, wrapper: number) {
  const inView = offset + start >= 0 && offset + start + size <= wrapper;
  return inView ? offset : Math.round((wrapper - size) / 2 - start);
}

/** Where the visible part of a side of the scene starts, and how long it is. */
function seenOf(side: number, scale: number, offset: number, wrapper: number) {
  const start = Math.max(0, Math.ceil(-offset / scale));
  return [start, Math.min(side, Math.floor((wrapper - offset) / scale)) - start];
}

/** Centres a picture with room to spare, and never moves the edge of a larger one into the wrapper. */
function keepInside(offset: number, picture: number, wrapper: number) {
  if (picture <= wrapper) return Math.floor((wrapper - picture) / 2);
  return Math.max(wrapper - picture, Math.min(0, offset));
}
