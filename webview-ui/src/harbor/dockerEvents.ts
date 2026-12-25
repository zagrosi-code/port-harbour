import { useEffect, useRef } from "react";
import { truncate } from "../../../src/text";
import type { DockerEvent } from "../types";
import { darken } from "./colors";
import { PIXEL_H, PIXEL_W, ZONE } from "./palette";

const NOTICE_MS = 2400;
const CROSSING_MS = 5500;
const BERTH_Y = ZONE.waterTop + 30;
const COURSES = {
  in: { startX: -20, endX: PIXEL_W - 100, hull: "#00f5ff" },
  out: { startX: PIXEL_W - 100, endX: PIXEL_W + 30, hull: "#5a3a78" }
};

export interface DockerNotice {
  text: string;
  color: string;
  expires: number;
}

let ships: { kind: keyof typeof COURSES; startT: number }[] = [];

/** Sends a ship when a container comes or goes. Returns a notice of the latest event. */
export function useDockerEvents(events: DockerEvent[]) {
  const notice = useRef<DockerNotice | null>(null);
  useEffect(() => {
    if (!events[0]) return;
    const { action, name, image, id } = events[0];
    const now = performance.now();
    notice.current = {
      text: `${action.toUpperCase()} ${truncate(name || image || id, 36)}`,
      color: actionColor(action),
      expires: now + NOTICE_MS
    };
    if (action === "start" || action === "create") ships.push({ kind: "in", startT: now });
    else if (action === "die" || action === "stop" || action === "kill") ships.push({ kind: "out", startT: now });
  }, [events]);
  return notice;
}

/** A new container sails in. A stopped one explodes at its berth and sails out. In a still harbour both lie half-way. */
export function drawDockerShips(ctx: CanvasRenderingContext2D, still: boolean) {
  const now = performance.now();
  ships = ships.filter((ship) => now <= ship.startT + CROSSING_MS);
  for (const { kind, startT } of ships) {
    const { startX, endX, hull } = COURSES[kind];
    const t = still ? 0.5 : Math.max(0, Math.min(1, (now - startT) / CROSSING_MS));
    const x = startX + (endX - startX) * t;
    const y = BERTH_Y + Math.sin(t * Math.PI * 4) * 0.6;
    // For sail-out: explosion at start, then smoke trail receding
    if (kind === "out" && t < 0.18) {
      // Boom!
      const ex = startX;
      const ey = BERTH_Y;
      const ringR = t * 30;
      ctx.strokeStyle = `rgba(255,150,40,${(1 - t * 5).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(ex, ey, ringR, 0, Math.PI * 2);
      ctx.stroke();
      // Flame particles
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2;
        const r = 3 + t * 18;
        ctx.fillStyle = k % 2 === 0 ? "#ff8c28" : "#ffde3c";
        ctx.fillRect(Math.floor(ex + Math.cos(ang) * r), Math.floor(ey + Math.sin(ang) * r), 1, 1);
      }
      continue;
    }
    ctx.fillStyle = hull;
    ctx.fillRect(Math.floor(x), Math.floor(y), 14, 3);
    ctx.fillStyle = darken(hull, 0.3);
    ctx.fillRect(Math.floor(x), Math.floor(y) + 2, 14, 1);
    ctx.fillStyle = "#cfd4d4";
    ctx.fillRect(Math.floor(x) + 4, Math.floor(y) - 2, 5, 2);
    ctx.fillStyle = "#241a10";
    ctx.fillRect(Math.floor(x) + 11, Math.floor(y) - 2, 1, 2);
    ctx.fillStyle = "rgba(218,218,228,0.6)";
    ctx.fillRect(Math.floor(x) + 11, Math.floor(y) - 4, 2, 1);
    const dir = kind === "in" ? -1 : 1;
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = `rgba(255,255,255,${(0.4 - k * 0.07).toFixed(2)})`;
      ctx.fillRect(Math.floor(x) + (dir > 0 ? 14 : -1) + dir * k * 3, Math.floor(y) + 1, 2, 1);
    }
    if (kind === "in" && t < 0.6) {
      ctx.fillStyle = "#39ff14";
      ctx.fillRect(Math.floor(x) + 6, Math.floor(y) - 6, 3, 2);
    }
  }
}

export function drawDockerNotice(ctx: CanvasRenderingContext2D, notice: DockerNotice, still: boolean) {
  const ttl = (notice.expires - performance.now()) / NOTICE_MS;
  if (ttl <= 0) return;
  const alpha = still ? 1 : ttl < 0.2 ? ttl * 5 : ttl > 0.8 ? (1 - ttl) * 5 : 1;
  ctx.font = "6px monospace";
  ctx.textBaseline = "top";
  const tw = Math.min(PIXEL_W - 220, ctx.measureText(notice.text).width + 18);
  const x = Math.floor((PIXEL_W - tw) / 2);
  // Below the small map, which can be anywhere from left to right
  const y = 34;
  ctx.fillStyle = `rgba(36,26,16,${(0.82 * alpha).toFixed(2)})`;
  ctx.fillRect(x, y, tw, 11);
  ctx.fillStyle = notice.color;
  ctx.fillRect(x, y, 3, 11);
  ctx.fillStyle = `rgba(255,233,168,${(0.9 * alpha).toFixed(2)})`;
  ctx.fillRect(x, y, tw, 1);
  ctx.fillRect(x, y + 10, tw, 1);
  ctx.fillStyle = `rgba(255,251,230,${alpha.toFixed(2)})`;
  ctx.fillText(notice.text, x + 7, y + 3);
}

/** Recent events, running along the bottom edge. In a still harbour, as many of the latest as fit. */
export function drawTicker(ctx: CanvasRenderingContext2D, events: DockerEvent[], still: boolean) {
  if (events.length === 0) return;
  const items = events
    .slice(0, 12)
    .map((e) => `${e.action} ${e.name || e.image || e.id.slice(0, 10)}`)
    .join("  •  ");
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  const fullText = `  •  ${items}  •  `;
  const tw = ctx.measureText(fullText).width;
  const speedPxPerSec = 24;
  const off = still ? 0 : (performance.now() * 0.001 * speedPxPerSec) % tw;
  const y = PIXEL_H - 9;
  // BG strip
  ctx.fillStyle = "rgba(20,12,40,0.85)";
  ctx.fillRect(0, y - 1, PIXEL_W, 9);
  ctx.fillStyle = "rgba(255,222,60,0.6)";
  ctx.fillRect(0, y - 1, PIXEL_W, 1);
  // Render text twice for seamless wrap
  ctx.fillStyle = "#ffe9a8";
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y - 1, PIXEL_W, 9);
  ctx.clip();
  ctx.fillText(fullText, -off, y + 1);
  if (!still) ctx.fillText(fullText, -off + tw, y + 1);
  ctx.restore();
}

function actionColor(action: string): string {
  switch (action) {
    case "start":
    case "create":
      return "#5fa371";
    case "die":
    case "stop":
    case "kill":
      return "#c97a72";
    case "pause":
      return "#e8c25a";
    case "pull":
      return "#7ec5d8";
    default:
      return "#9b8fc4";
  }
}
