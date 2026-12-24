import { activityLabel, type Conn, forwardLabel } from "../types";
import type { ScenicHit } from "./hits";
import { PIXEL_H, PIXEL_W } from "./palette";
import type { Area } from "./view";

interface Look {
  background: string;
  border: string;
  indent: number;
  mark?: string;
}

/** Draws a box beside the mouse, on the side where it is in view. */
function drawBox(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  lines: string[],
  { background, border, indent, mark }: Look,
  seen: Area = { x: 0, y: 0, w: PIXEL_W, h: PIXEL_H }
) {
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  const w = Math.max(...lines.map((l) => Math.ceil(ctx.measureText(l).width))) + 8;
  const h = lines.length * 7 + 6;
  let x = Math.floor(px) + 6;
  let y = Math.floor(py) - h - 4;
  if (x + w > seen.x + seen.w - 2) x = Math.max(seen.x + 2, Math.floor(px) - w - 6);
  if (y < seen.y + 2) y = Math.floor(py) + 8;
  ctx.fillStyle = background;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = border;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);
  if (mark) {
    ctx.fillStyle = mark;
    ctx.fillRect(x + 2, y + 2, 3, 1);
  }
  ctx.fillStyle = "#fffbe6";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x + indent, y + 3 + i * 7);
  }
}

export function drawScenicTooltip(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  hit: ScenicHit,
  seen?: Area
) {
  drawBox(ctx, px, py, hit.lines, {
    background: "rgba(36,26,16,0.9)", border: "#e25c66", indent: 7, mark: "#ffde3c"
  }, seen);
}

export function drawTooltip(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  conn: Conn,
  seen?: Area
) {
  const lines = [`port ${conn.port}${conn.framework ? "  " + conn.framework : ""}`];
  if (conn.forward) lines.push(forwardLabel(conn));
  if (activityLabel(conn)) lines.push(activityLabel(conn));
  if (conn.project) {
    lines.push(conn.project.length > 48 ? conn.project.slice(0, 47) + "…" : conn.project);
  }
  if (!conn.framework && conn.service) lines.push(`port hint  ${conn.service}`);
  lines.push(
    `${conn.proto}${conn.ipv6 ? "6" : ""}  ${conn.state}`,
    `${conn.process}${conn.pid != null ? "  pid " + conn.pid : ""}`,
    conn.local
  );
  drawBox(ctx, px, py, lines, { background: "rgba(36,26,16,0.85)", border: "#ffe9a8", indent: 4 }, seen);
}
