import { memo, useEffect, useRef } from "react";
import { useHoverColors } from "./appearance";
import { drawPortrait, NIGHT, PORTRAIT, type Sitter } from "./harbor/portrait";
import "./portrait.css";

/** One pixel of the harbour is two of the page. */
const SCALE = 2;
/** The same night, for both sides of it */
const AROUND = `linear-gradient(${NIGHT.flatMap(([y, color], i) => [`${color} ${y * SCALE}px`, `${color} ${(NIGHT[i + 1]?.[0] ?? PORTRAIT.h) * SCALE}px`]).join(", ")})`;

/** A vessel or an empty berth out of the harbour. It stands beside words that say the same, so nobody has to describe it. */
export const Portrait = memo(function Portrait(sitter: Sitter) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colors = useHoverColors();
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawPortrait(ctx, sitter, colors);
  });
  return (
    <span className="portrait" style={{ background: AROUND }}>
      <canvas ref={canvas} aria-hidden="true" width={PORTRAIT.w} height={PORTRAIT.h} style={{ width: PORTRAIT.w * SCALE, height: PORTRAIT.h * SCALE }} />
    </span>
  );
});
