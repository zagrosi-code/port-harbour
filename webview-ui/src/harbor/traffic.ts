import { type Conn, connKey } from "../types";
import type { Building } from "./skyline";
import type { ShipHit, VesselHit } from "./vessel";

const HISTORY_LEN = 30;

/** The latest client counts of every listener, by its key. */
const portHistory = new Map<string, number[]>();

/** Takes a sample of every listener. In a still harbour a history takes only changes, so that it does not run on. */
export function recordPortTraffic(counts: ReadonlyMap<Conn, number>, still = false) {
  const seen = new Set<string>();
  for (const [conn, count] of counts) {
    const key = connKey(conn);
    seen.add(key);
    const samples = portHistory.get(key) ?? [];
    if (still && samples.at(-1) === count) continue;
    samples.push(count);
    if (samples.length > HISTORY_LEN) samples.shift();
    portHistory.set(key, samples);
  }
  for (const key of portHistory.keys()) {
    if (!seen.has(key)) portHistory.delete(key);
  }
}

/** Buildings glow with the traffic of their process. */
export function drawHeatMap(
  ctx: CanvasRenderingContext2D,
  clients: ReadonlyMap<Conn, number>,
  front: Building[],
  frame: number
) {
  for (const b of front) {
    const traffic = b.ports.reduce(
      (acc, p) => acc + (clients.get(p) ?? 0),
      0
    );
    if (traffic <= 0) continue;
    const intensity = Math.min(1, traffic / 10);
    const pulse = (Math.sin(frame * 0.1) + 1) / 2;
    ctx.fillStyle = `rgba(255,64,96,${(intensity * (0.25 + pulse * 0.15)).toFixed(2)})`;
    ctx.fillRect(b.x, b.topY, b.width, b.height);
  }
}

/** Glowing lines from every vessel to the next five, brighter with more traffic, with a pulse along each. */
export function drawNetworkGraph(
  ctx: CanvasRenderingContext2D,
  vessels: VesselHit[],
  clients: ReadonlyMap<Conn, number>,
  frame: number
) {
  const hits = [...vessels].sort((a, b) => a.x - b.x);
  for (let i = 0; i < hits.length; i++) {
    for (let j = i + 1; j <= i + 5 && j < hits.length; j++) {
      const a = hits[i];
      const b = hits[j];
      const ax = a.x + a.w / 2;
      const ay = a.y + a.h / 2;
      const bx = b.x + b.w / 2;
      const by = b.y + b.h / 2;
      const traffic =
        (clients.get(a.conn) ?? 0) + (clients.get(b.conn) ?? 0);
      const intensity = Math.min(1, 0.2 + traffic * 0.1);
      ctx.strokeStyle = `rgba(0,245,255,${(0.35 * intensity).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      // Pulse dot moving along line
      const t = ((frame + i * 7 + j * 11) % 90) / 90;
      const px = ax + (bx - ax) * t;
      const py = ay + (by - ay) * t;
      ctx.fillStyle = "rgba(255,233,168,0.9)";
      ctx.fillRect(Math.floor(px), Math.floor(py), 1, 1);
    }
  }
}

/** The port history of every vessel that has had clients, where there is room below its hull. The selected one's is larger. */
export function drawSparklines(
  ctx: CanvasRenderingContext2D,
  selectedKey: string | null,
  hits: ShipHit[]
) {
  for (const hit of hits) {
    const hist = portHistory.get(hit.key);
    if (!hist || hist.length < 2) continue;
    const max = Math.max(...hist);
    if (max === 0) continue;
    const isSelected = hit.key === selectedKey;
    const w = isSelected ? 40 : hit.history;
    if (w <= 0) continue;
    const h = isSelected ? 8 : 4;
    const sx = hit.x + Math.floor((hit.w - w) / 2);
    const sy = hit.y + hit.h;
    if (isSelected) {
      ctx.fillStyle = "rgba(20,12,40,0.7)";
      ctx.fillRect(sx, sy, w, h);
    }
    ctx.fillStyle = isSelected
      ? "rgba(255,233,168,0.8)"
      : "rgba(255,233,168,0.55)";
    for (let i = 0; i < hist.length; i++) {
      const x = sx + Math.floor((i / Math.max(1, hist.length - 1)) * (w - 1));
      const val = hist[i] / max;
      const yy = sy + h - 1 - Math.floor(val * (h - 2));
      ctx.fillRect(x, yy, 1, 1);
    }
  }
}
