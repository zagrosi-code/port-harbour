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

/** In whole pixels, as Chromium on Linux may round it. Elsewhere it is a little less. */
const CHARACTER_W = 4;

/** Where they do not fit on one line after the name, they stand without it, on as many lines as they need. */
export function layOutCounts(
  room: number,
  listen: number,
  clients: string,
  containers: number,
  expected: readonly ExpectedPort[]
): Counts {
  const present = countPresent(expected);
  const counts = [
    ...(present === undefined ? [] : [`expected=${present}/${expected.length}`]),
    `listen=${listen}`, `clients=${clients}`, `containers=${containers}`
  ];
  const all = ["Port Harbour", ...counts].join("  ");
  const most = Math.max(60, room - 4);
  // A line begins four pixels after its plate.
  const plateOf = (line: string) => 4 + line.length * CHARACTER_W;
  const fits = (line: string) => plateOf(line) <= most;
  const lines = fits(all) ? [all] : counts.reduce<string[]>((lines, count) => {
    const longer = [...lines.slice(-1), count].join("  ");
    return fits(longer) ? [...lines.slice(0, -1), longer] : [...lines, count];
  }, []);
  const width = Math.min(most, Math.max(present === undefined ? 200 : 260, plateOf(all)));
  return { lines, width, height: 3 + lines.length * 9 };
}

/** Stands below the counts and is no wider than they are. `left` is where the part of the harbour in view begins. */
export function drawMiniMap(
  ctx: CanvasRenderingContext2D,
  left: number,
  counts: Counts,
  front: Building[],
  vessels: VesselHit[],
  containers: number
) {
  const mx = left + 6;
  const my = counts.height + 6;
  const mw = Math.min(80, counts.width - 2);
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
