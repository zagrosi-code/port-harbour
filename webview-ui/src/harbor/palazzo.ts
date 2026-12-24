import type { DockerContainer } from "../types";
import { addScenicHit } from "./hits";
import { drawPixelText, PALETTE, PIXEL_W, pixelTextWidth, ZONE } from "./palette";

const px = PIXEL_W - 92;
const py = 130;
const pw = 86;
const ph = ZONE.seawallTop - py;

/** The home of Docker. Every lit window is a running container. */
export function drawPalazzo(
  ctx: CanvasRenderingContext2D,
  running: DockerContainer[],
  stopped: DockerContainer[],
  frame: number
) {
  // Body
  ctx.fillStyle = PALETTE.palazzoWall;
  ctx.fillRect(px, py, pw, ph);
  // Roof
  ctx.fillStyle = PALETTE.palazzoRoof;
  ctx.fillRect(px - 2, py - 4, pw + 4, 4);
  // Chimney
  ctx.fillStyle = PALETTE.palazzoWall;
  ctx.fillRect(px + pw - 14, py - 12, 8, 8);
  ctx.fillStyle = PALETTE.palazzoRoof;
  ctx.fillRect(px + pw - 14, py - 13, 8, 1);
  // Windows (grid) — each lit window = 1 running container, hoverable
  const cols = 5;
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = px + 6 + c * 16;
      const wy = py + 6 + r * 18;
      ctx.fillStyle = PALETTE.palazzoTrim;
      ctx.fillRect(wx - 1, wy - 1, 8, 12);
      ctx.fillStyle = PALETTE.window;
      ctx.fillRect(wx, wy, 6, 10);
      const idx = r * cols + c;
      if (idx < running.length) {
        ctx.fillStyle = PALETTE.windowGlow;
        ctx.fillRect(wx + 1, wy + 1, 4, 8);
        const container = running[idx];
        addScenicHit({
          key: `cont:${container.id}`,
          x: wx - 2,
          y: wy - 1,
          w: 9,
          h: 12,
          label: container.name,
          lines: [
            container.name || container.id,
            container.image,
            container.status,
            container.ports.length > 0
              ? container.ports
                  .slice(0, 2)
                  .map((p) => `${p.host_port ?? "·"}→${p.container_port}/${p.proto}`)
                  .join(" ")
              : "no exposed ports"
          ]
        });
      }
      ctx.fillStyle = PALETTE.windowShutter;
      ctx.fillRect(wx - 2, wy - 1, 1, 12);
      ctx.fillRect(wx + 6, wy - 1, 1, 12);
    }
  }
  // Balcony
  ctx.fillStyle = PALETTE.palazzoBalc;
  ctx.fillRect(px, py + ph - 10, pw, 2);
  for (let i = 0; i < pw; i += 3) {
    ctx.fillStyle = PALETTE.palazzoBalc;
    ctx.fillRect(px + i, py + ph - 8, 1, 6);
  }
  // Stone plaque sign above main entrance (pixel font for crisp scaling)
  const plaqueText = `DOCKER ${running.length}/${running.length + stopped.length}`;
  const dtw = pixelTextWidth(plaqueText);
  const ptw = dtw + 8;
  const px0 = px + Math.floor((pw - ptw) / 2);
  const py0 = py + 2;
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(px0 - 1, py0 - 1, ptw + 2, 9);
  ctx.fillStyle = "#e6c97a";
  ctx.fillRect(px0, py0, ptw, 7);
  ctx.fillStyle = "#a37a2e";
  ctx.fillRect(px0, py0 + 6, ptw, 1);
  drawPixelText(ctx, plaqueText, px0 + 4, py0 + 1, "#241a10");
  // Stopped containers as crates on the front terrace (small grey blocks)
  for (let i = 0; i < Math.min(stopped.length, 8); i++) {
    ctx.fillStyle = "#5a4a3a";
    ctx.fillRect(px + 4 + i * 8, py + ph - 6, 6, 3);
    ctx.fillStyle = "#3a2c1c";
    ctx.fillRect(px + 4 + i * 8, py + ph - 6, 6, 1);
  }
  // Smoke from chimney
  const phase = Math.floor(frame / 6) % 6;
  ctx.fillStyle = PALETTE.smoke;
  ctx.fillRect(px + pw - 12, py - 14 - phase, 4, 2);
  ctx.fillRect(px + pw - 10, py - 16 - phase, 2, 2);
}

/** Warm air over a palazzo with many running containers. */
export function drawHeatShimmer(
  ctx: CanvasRenderingContext2D,
  running: number,
  frame: number
) {
  if (running < 3) return;
  // Wavy heat distortion overlay
  for (let dy = 0; dy < ph; dy++) {
    const wave = Math.sin((dy + frame * 0.2) * 0.5) * 1.5;
    const alpha = 0.05 * (running / 10);
    ctx.fillStyle = `rgba(255,200,150,${alpha.toFixed(3)})`;
    ctx.fillRect(px + wave, py + dy, pw, 1);
  }
}
