import { type Conn, connKey } from "../types";
import type { Building } from "./skyline";
import { TICKER } from "./dockerEvents";
import { PALETTE, PIXEL_H } from "./palette";
import type { ShipHit } from "./vessel";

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

/** The more clients the programs of a house have, the warmer it glows. */
export function drawHeatMap(
  ctx: CanvasRenderingContext2D,
  clients: ReadonlyMap<Conn, number>,
  front: Building[],
  frame: number
) {
  const pulse = (Math.sin(frame * 0.1) + 1) / 2;
  for (const { ports, x, topY, width, height } of front) {
    const traffic = ports.reduce((sum, port) => sum + (clients.get(port) ?? 0), 0);
    if (!traffic) continue;
    ctx.fillStyle = `rgba(255,150,50,${(0.18 + Math.min(1, traffic / 10) * (0.3 + pulse * 0.12)).toFixed(2)})`;
    ctx.fillRect(x, topY, width, height);
  }
}

/** From one dot of a line to the next */
const DOTS = 4;

/** Dotted lines from every vessel to the next five, brighter with more traffic, with a light that runs along each. */
export function drawNetworkGraph(
  ctx: CanvasRenderingContext2D,
  hits: readonly ShipHit[],
  clients: ReadonlyMap<Conn, number>,
  frame: number
) {
  const ends = hits.flatMap(({ conn, x, y, w, h }) => (conn ? [{ x: x + w / 2, y: y + h / 2, traffic: clients.get(conn) ?? 0 }] : []))
    .sort((a, b) => a.x - b.x);
  for (const [i, a] of ends.entries()) {
    for (const [j, b] of ends.slice(i + 1, i + 6).entries()) {
      const dots = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / DOTS));
      const dot = (at: number) => ctx.fillRect(Math.round(a.x + (b.x - a.x) * at), Math.round(a.y + (b.y - a.y) * at), 1, 1);
      ctx.fillStyle = `rgba(255,244,214,${Math.min(0.75, 0.25 + (a.traffic + b.traffic) * 0.05).toFixed(2)})`;
      for (let n = 0; n <= dots; n++) dot(n / dots);
      ctx.fillStyle = PALETTE.lampGlow;
      dot(((frame + i * 18 + j * 11) % 90) / 90);
    }
  }
}

/** The port history of every vessel that has had clients, where there is room below its hull. The selected one's is larger. */
export function drawSparklines(
  ctx: CanvasRenderingContext2D,
  selectedKey: string | null,
  hits: ShipHit[],
  isTextRunning: boolean
) {
  for (const hit of hits) {
    const hist = portHistory.get(hit.key);
    if (!hist || hist.length < 6) continue;
    const max = Math.max(...hist);
    if (max === 0) continue;
    const isSelected = hit.key === selectedKey;
    const w = isSelected ? 40 : hit.history;
    if (w <= 0) continue;
    const h = isSelected ? 8 : 4;
    const sx = hit.x + Math.floor((hit.w - w) / 2);
    const sy = Math.min(hit.y + hit.h + 3, PIXEL_H - h);
    if (isTextRunning && sy + h > PIXEL_H - TICKER.height) {
      // The text of Docker runs behind the history of the chosen one, as behind the hulls. The others would only spoil it.
      if (!isSelected) continue;
      const top = Math.max(hit.y + hit.h, PIXEL_H - TICKER.height);
      ctx.fillStyle = TICKER.ground;
      ctx.fillRect(sx - 2, top, w + 4, PIXEL_H - top);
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
