import { useEffect } from "react";
import type { DockerEvent } from "../types";
import { darken } from "./colors";
import { PIXEL_H, PIXEL_W, ZONE } from "./palette";
import { drawText, textWidth } from "./pixelText";

const CROSSING_MS = 5500;
const BERTH_Y = ZONE.waterTop + 30;
const HULLS = { in: "#4b91ad", out: "#5a4a5e" };
const courseOf = (kind: keyof typeof HULLS) =>
  ({ hull: HULLS[kind], ...(kind === "in" ? { startX: -20, endX: PIXEL_W - 100 } : { startX: PIXEL_W - 100, endX: PIXEL_W + 30 }) });

let ships: { kind: keyof typeof HULLS; startT: number }[] = [];

/** Sends a ship when a container comes or goes. */
export function useDockerShips(events: DockerEvent[]) {
  useEffect(() => {
    if (!events[0]) return;
    const { action } = events[0];
    const now = performance.now();
    if (action === "start" || action === "create") ships.push({ kind: "in", startT: now });
    else if (action === "die" || action === "stop" || action === "kill") ships.push({ kind: "out", startT: now });
  }, [events]);
}

/** A new container sails in. A stopped one explodes at its berth and sails out. In a still harbour both lie half-way. */
export function drawDockerShips(ctx: CanvasRenderingContext2D, still: boolean) {
  const now = performance.now();
  ships = ships.filter((ship) => now <= ship.startT + CROSSING_MS);
  for (const { kind, startT } of ships) {
    const { startX, endX, hull } = courseOf(kind);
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
      ctx.fillStyle = "#5fa371";
      ctx.fillRect(Math.floor(x) + 6, Math.floor(y) - 6, 3, 2);
    }
  }
}

/** The band at the lower edge in which the text runs */
export const TICKER = { height: 13, ground: "#2b211c" };

/** Recent events, running along the bottom edge. In a still harbour, as many of the latest as fit. */
export function drawTicker(ctx: CanvasRenderingContext2D, events: DockerEvent[], still: boolean) {
  if (events.length === 0) return;
  const items = events
    .slice(0, 12)
    .map((e) => `${e.action} ${e.name || e.image || e.id.slice(0, 10)}`)
    .join("  ·  ");
  const text = `${items}  ·  `;
  const w = textWidth(text) + 1;
  const off = still ? 0 : Math.floor(performance.now() * 0.024) % w;
  const y = PIXEL_H - TICKER.height;
  ctx.fillStyle = TICKER.ground;
  ctx.fillRect(0, y, PIXEL_W, TICKER.height);
  for (let x = -off; x < PIXEL_W; x += w) {
    drawText(ctx, text, x + 4, y + 3, "#fff4d6");
    if (still) break;
  }
}
