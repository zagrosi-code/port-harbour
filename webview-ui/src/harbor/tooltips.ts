import { NOBODY, presenceLabel, purposeLabel } from "../../../src/expected";
import { truncate } from "../../../src/text";
import { forwardLabel, statusLabel } from "../types";
import type { ScenicHit } from "./hits";
import { PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";
import { drawText, fitText, inPixelLetters, textWidth } from "./pixelText";
import type { Point } from "./pointer";
import type { Sight } from "./sights";
import type { ShipHit } from "./vessel";
import type { Area } from "./view";
import { isUnclear } from "./words";

/** What a theme can ask for. */
export interface TooltipColors {
  background: string;
  border: string;
  text: string;
}

interface Look extends TooltipColors {
  mark?: string;
}

const TOOLTIP_LINE = 10;
const VESSEL: Look = { background: "#fff4d6", border: "#2b211c", text: "#1d1712" };
const SCENERY: Look = { ...VESSEL, mark: "#c86457" };

/** Finds a place for a box of this size, all of it in view, or its beginning if the view is lower. */
type Placing = (w: number, h: number, seen: Area) => Point;

function besideMouse(px: number, py: number): Placing {
  return (w, h, seen) => {
    let x = Math.floor(px) + 6;
    let y = Math.floor(py) - h - 4;
    if (x + w > seen.x + seen.w - 2) x = Math.max(seen.x + 2, Math.floor(px) - w - 6);
    if (y < seen.y + 2) y = Math.max(seen.y + 2, Math.min(Math.floor(py) + 8, seen.y + seen.h - h - 2));
    return { x, y };
  };
}

/** Leaves room for the mark around what the keyboard is on. */
function overSight({ area }: Sight): Placing {
  return (w, h, seen) => {
    const above = Math.floor(area.y) - h - 8;
    const below = Math.max(seen.y + 2, Math.min(Math.ceil(area.y + area.h) + 8, seen.y + seen.h - h - 2));
    return {
      x: Math.max(seen.x + 2, Math.min(Math.floor(area.x), seen.x + seen.w - w - 2)),
      y: above < seen.y + 2 ? below : above
    };
  };
}

function drawBox(
  ctx: CanvasRenderingContext2D,
  placing: Placing,
  says: string[],
  look: Look,
  seen: Area = { x: 0, y: SKY_TOP, w: PIXEL_W, h: PIXEL_H - SKY_TOP },
  colors: TooltipColors = look
) {
  const { mark } = look;
  const lines = says.map(inPixelLetters).filter(Boolean);
  const w = Math.min(Math.max(...lines.map((line, i) => textWidth(line, !i))) + 12, seen.w - 4);
  const h = lines.length * TOOLTIP_LINE + 9;
  const { x, y } = placing(w, h, seen);
  ctx.fillStyle = colors.border;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colors.background;
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  if (mark) {
    ctx.fillStyle = colors === look ? mark : colors.border;
    ctx.fillRect(x + 1, y + 1, 2, h - 2);
  }
  for (const [i, line] of lines.entries()) {
    drawText(ctx, fitText(line, w - 12, !i), x + 6, y + 6 + i * TOOLTIP_LINE, colors.text, !i);
  }
}

export function drawScenicTooltip(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  hit: ScenicHit,
  seen?: Area,
  colors?: TooltipColors
) {
  drawBox(ctx, besideMouse(px, py), hit.lines, SCENERY, seen, colors);
}

export function drawTooltip(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  lines: string[],
  seen?: Area,
  colors?: TooltipColors
) {
  drawBox(ctx, besideMouse(px, py), lines, VESSEL, seen, colors);
}

/** Says what the keyboard is on. */
export function drawSightTooltip(ctx: CanvasRenderingContext2D, sight: Sight, seen?: Area, colors?: TooltipColors) {
  drawBox(ctx, overSight(sight), sight.lines, sight.kind === "Vessels" ? VESSEL : SCENERY, seen, colors);
}

/** What there is to say of a berth: what is expected there, and who is. */
export function berthLines({ port, expected, conn, reach }: Pick<ShipHit, "port" | "expected" | "conn" | "reach">, now?: number): string[] {
  if (!conn) {
    const started = new Set(expected.filter(({ start }) => start).map(presenceLabel));
    return [`port ${port}`, ...expected.map(purposeLabel), ...(started.size ? started : [NOBODY])];
  }
  const status = statusLabel(conn, now);
  const lines = [
    `port ${port}${conn.framework ? "  " + conn.framework : ""}`,
    ...expected.map((entry) => (entry.now?.is === "taken" ? "Taken. " : "") + purposeLabel(entry))
  ];
  if (isUnclear(expected)) lines.push("Nobody can tell whether this is it");
  if (conn.forward) lines.push(forwardLabel(conn));
  if (conn.leftover) lines.push("Leftover");
  if (status) lines.push(status);
  if (conn.project) lines.push(truncate(conn.project, 48));
  if (reach) lines.push(reach);
  if (!conn.framework && conn.service) lines.push(`port hint  ${conn.service}`);
  lines.push(
    `${conn.proto}${conn.ipv6 ? "6" : ""}  ${conn.state}`,
    `${conn.process}${conn.pid != null ? "  pid " + conn.pid : ""}`,
    conn.local
  );
  return lines;
}
