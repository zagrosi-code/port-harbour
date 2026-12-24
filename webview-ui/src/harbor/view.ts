import { useEffect, useRef, useState } from "react";
import { PIXEL_H, PIXEL_W } from "./palette";

/** How large the harbour is shown and which part of it. At a zoom of 1 it fills the height of the wrapper. */
export function useView() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const height = wrapper.clientHeight * zoom;
      const width = height * (PIXEL_W / PIXEL_H);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(wrapper);
    fit();
    return () => observer.disconnect();
  }, [zoom]);

  return {
    wrapperRef,
    canvasRef,
    panX,
    panY,
    /** Puts the top left corner here in the wrapper, as far as the edges allow. A picture that fits is centred. */
    panTo(x: number, y: number) {
      const canvas = canvasRef.current;
      const wrapper = wrapperRef.current;
      if (!canvas || !wrapper) return;
      setPanX(keepInside(x, canvas.clientWidth, wrapper.clientWidth));
      setPanY(keepInside(y, canvas.clientHeight, wrapper.clientHeight));
    },
    zoomBy(step: number) {
      setZoom((z) => Math.min(3, Math.max(0.5, z + step)));
    },
    reset() {
      setZoom(1);
      setPanX(0);
      setPanY(0);
    }
  };
}

/** Centres a picture with room to spare, and never moves the edge of a larger one into the wrapper. */
function keepInside(offset: number, picture: number, wrapper: number) {
  if (picture <= wrapper) return Math.floor((wrapper - picture) / 2);
  return Math.max(wrapper - picture, Math.min(0, offset));
}
