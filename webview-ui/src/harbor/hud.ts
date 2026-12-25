import { countPresent, type ExpectedPort } from "../../../src/expected";
import { PIXEL_W } from "./palette";
import type { Building } from "./skyline";
import type { VesselHit } from "./vessel";

/** `left` is where the part of the harbour in view begins. */
export function drawMiniMap(
  ctx: CanvasRenderingContext2D,
  left: number,
  front: Building[],
  vessels: VesselHit[],
  containers: number
) {
  // Top-left mini-map overview (60x16).
  const mx = left + 6;
  const my = 18;
  const mw = 80;
  const mh = 14;
  ctx.fillStyle = "rgba(20,12,40,0.75)";
  ctx.fillRect(mx, my, mw, mh);
  ctx.fillStyle = "rgba(255,233,168,0.6)";
  ctx.fillRect(mx, my, mw, 1);
  ctx.fillRect(mx, my + mh - 1, mw, 1);
  // Buildings = thin lines
  for (const b of front) {
    const fx = mx + Math.floor((b.x / PIXEL_W) * mw);
    const fw = Math.max(1, Math.floor((b.width / PIXEL_W) * mw));
    const fh = Math.max(2, Math.floor((b.height / 80) * 6));
    ctx.fillStyle = "rgba(234,210,179,0.7)";
    ctx.fillRect(fx, my + mh - 2 - fh, fw, fh);
  }
  // Palazzo
  ctx.fillStyle = "#a64a36";
  ctx.fillRect(mx + mw - 8, my + mh - 8, 6, 6);
  // Boats = colored dots
  for (const h of vessels) {
    const bx = mx + Math.floor(((h.x + h.w / 2) / PIXEL_W) * mw);
    const by = my + mh - 2;
    ctx.fillStyle = "#39ff14";
    ctx.fillRect(bx, by, 1, 1);
  }
  // Counter
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#fffbe6";
  ctx.fillText(`map ${containers}c ${vessels.length}b`, mx + 2, my + 2);
}

export function drawHud(
  ctx: CanvasRenderingContext2D,
  left: number,
  listen: number,
  clients: string,
  containers: number,
  expected: readonly ExpectedPort[]
) {
  const present = countPresent(expected);
  ctx.fillStyle = "rgba(36,26,16,0.55)";
  ctx.fillRect(left + 4, 4, present === undefined ? 200 : 260, 12);
  ctx.fillStyle = "#fffbe6";
  ctx.font = "6px monospace";
  ctx.textBaseline = "top";
  // A narrow view shows only the beginning.
  ctx.fillText(
    `Port Harbour${present === undefined ? "" : `  expected=${present}/${expected.length}`}`
      + `  listen=${listen}  clients=${clients}  containers=${containers}`,
    left + 8,
    7
  );
}
