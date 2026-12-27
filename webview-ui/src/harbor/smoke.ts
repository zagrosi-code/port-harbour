import { strHash } from "./hash";
import type { Building } from "./skyline";

export function drawChimneySmoke(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  // Top 3 buildings by port count get THICK smoke (busy processes).
  const sorted = [...front].sort((a, b) => b.ports.length - a.ports.length);
  const busy = new Set(sorted.slice(0, 3).map((b) => b.process));
  for (const b of front) {
    const isBusy = busy.has(b.process);
    if (!isBusy && (strHash(b.process) >> 6) % 2 !== 0) continue;
    const cx = b.x + Math.floor(b.width * 0.7) + 1;
    const cyTop = b.topY - 8;
    drawSmokePuff(ctx, cx, cyTop, frame + strHash(b.process) % 60, false, isBusy ? b.ports.length : 1);
  }
}

export function drawBackChimneySmoke(
  ctx: CanvasRenderingContext2D,
  back: Building[],
  frame: number
) {
  for (const b of back) {
    if ((strHash(b.process) >> 3) % 3 !== 0) continue;
    const cx = b.x + Math.floor(b.width * 0.6);
    const cyTop = b.topY - 4;
    drawSmokePuff(ctx, cx, cyTop, frame + strHash(b.process) % 90, true);
  }
}

function drawSmokePuff(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  faded: boolean = false,
  intensity: number = 1
) {
  // intensity 1 = normal, >1 = thicker (busy process)
  const puffCount = Math.min(8, 4 + intensity);
  const baseSize = Math.min(3, 1 + Math.floor(intensity / 3));
  for (let i = 0; i < puffCount; i++) {
    const phase = (frame + i * 12) % 70;
    const dy = -phase * 0.55;
    const drift = Math.sin(phase * 0.1 + i) * (1.5 + intensity * 0.3);
    const py = y + dy;
    const alpha = (1 - phase / 70) * (faded ? 0.4 : 0.7);
    if (alpha < 0.05) continue;
    const size = baseSize + Math.floor(phase / 18);
    ctx.fillStyle = `rgba(218,218,228,${alpha.toFixed(2)})`;
    // A square with its corners cut off
    const [left, top, cut] = [Math.floor(x + drift), Math.floor(py), size > 2 ? 1 : 0];
    ctx.fillRect(left + cut, top, size - 2 * cut, size);
    if (cut) for (const side of [left, left + size - 1]) ctx.fillRect(side, top + 1, 1, size - 2);
  }
}
