import { countPresent, type ExpectedPort } from "../../../src/expected";
import { PIXEL_W } from "./palette";
import type { Building } from "./skyline";
import type { VesselHit } from "./vessel";

/** What the counts say, line by line, and how much of the picture they cover. */
interface Counts {
  lines: string[];
  width: number;
  height: number;
}

/** Where they do not fit on one line after the name, they stand without it, on as many lines as they need. */
export function layOutCounts(
  room: number,
  listen: number,
  clients: string,
  containers: number,
  expected: readonly ExpectedPort[]
): Counts {
  const present = countPresent(expected);
  const width = Math.min(present === undefined ? 200 : 260, Math.max(60, room));
  // No font of this size has wider characters.
  const fits = (line: string) => line.length * 3.7 + 8 <= width;
  const counts = [
    ...(present === undefined ? [] : [`expected=${present}/${expected.length}`]),
    `listen=${listen}`, `clients=${clients}`, `containers=${containers}`
  ];
  const all = ["Port Harbour", ...counts].join("  ");
  const lines = fits(all) ? [all] : counts.reduce<string[]>((lines, count) => {
    const longer = [...lines.slice(-1), count].join("  ");
    return fits(longer) ? [...lines.slice(0, -1), longer] : [...lines, count];
  }, []);
  return { lines, width, height: 3 + lines.length * 9 };
}

/** `left` is where the part of the harbour in view begins, and `top` is below the counts. */
export function drawMiniMap(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  front: Building[],
  vessels: VesselHit[],
  containers: number
) {
  // Top-left mini-map overview (60x16).
  const mx = left + 6;
  const my = top;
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

export function drawCounts(ctx: CanvasRenderingContext2D, left: number, { lines, width, height }: Counts) {
  ctx.fillStyle = "rgba(36,26,16,0.55)";
  ctx.fillRect(left + 4, 4, width, height);
  ctx.fillStyle = "#fffbe6";
  ctx.font = "6px monospace";
  ctx.textBaseline = "top";
  lines.forEach((line, index) => ctx.fillText(line, left + 8, 7 + index * 9));
}
