import type { DockerContainer } from "../types";
import { addScenicHit } from "./hits";
import { PALETTE, PIXEL_W, SKY_TOP, ZONE } from "./palette";
import { drawPixelText, pixelTextWidth } from "./pixelText";

const py = 130;
const pw = 86;
const ph = ZONE.seawallTop - py;
/** The row in which its roof begins */
export const PALAZZO_ROOF = py - 4;

const [COLS, ROWS] = [5, 4];
/** Down to here the zoom buttons cover the corner of the picture, however small it is shown */
const BUTTONS_H = 36;

/** Where a container's window is */
function windowAt(index: number) {
  return { x: PIXEL_W - 92 + 6 + (index % COLS) * 16, y: py + 14 + Math.floor(index / COLS) * 17 };
}

/** The home of Docker, as it looks at noon. Every lit window is a running container, and every crate a stopped one. */
export function drawPalazzo(ctx: CanvasRenderingContext2D, running: number, stopped: number, areLampsLit: boolean) {
  const px = PIXEL_W - 92;
  // Body, with a corner of dressed stones on each side
  ctx.fillStyle = PALETTE.palazzoWall;
  ctx.fillRect(px, py, pw, ph);
  ctx.fillStyle = "#c65c4a";
  for (let y = py + 1; y < py + ph; y += 6) {
    ctx.fillRect(px, y, 4, 3);
    ctx.fillRect(px + pw - 4, y, 4, 3);
  }
  // Roof and chimney
  ctx.fillStyle = PALETTE.palazzoRoof;
  ctx.fillRect(px - 2, PALAZZO_ROOF, pw + 4, 4);
  ctx.fillRect(px + pw - 14, py - 13, 8, 1);
  ctx.fillStyle = PALETTE.palazzoWall;
  ctx.fillRect(px + pw - 14, py - 12, 8, 8);
  for (let i = 0; i < COLS * ROWS; i++) {
    const { x, y } = windowAt(i);
    ctx.fillStyle = PALETTE.palazzoTrim;
    ctx.fillRect(x - 1, y - 1, 8, 12);
    ctx.fillStyle = PALETTE.window;
    ctx.fillRect(x, y, 6, 10);
    if (i < running) {
      ctx.fillStyle = PALETTE.windowGlow;
      ctx.fillRect(x + 1, y + 1, 4, 8);
    }
    ctx.fillStyle = PALETTE.windowShutter;
    ctx.fillRect(x - 2, y - 1, 1, 12);
    ctx.fillRect(x + 6, y - 1, 1, 12);
  }
  // Balcony
  ctx.fillStyle = PALETTE.palazzoBalc;
  ctx.fillRect(px, py + ph - 10, pw, 2);
  for (let i = 0; i < pw; i += 3) ctx.fillRect(px + i, py + ph - 8, 1, 6);
  // Its name on a sign over the windows, or over the balcony where a low window hides the roof
  const name = "DOCKER";
  const w = pixelTextWidth(name) + 8;
  const left = px + Math.floor((pw - w) / 2);
  const top = SKY_TOP + BUTTONS_H > py ? py + ph - 21 : py + 1;
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(left - 1, top, w + 2, 9);
  ctx.fillStyle = areLampsLit ? PALETTE.lampGlow : "#f0dca4";
  ctx.fillRect(left, top + 1, w, 7);
  drawPixelText(ctx, name, left + 4, top + 2, "#241a10");
  for (let i = 0; i < Math.min(stopped, 8); i++) {
    ctx.fillStyle = "#7c6a55";
    ctx.fillRect(px + 4 + i * 8, py + ph - 6, 6, 4);
    ctx.fillStyle = "#b09a7c";
    ctx.fillRect(px + 4 + i * 8, py + ph - 6, 6, 1);
  }
}

/** Smoke, and what each lit window has to say */
export function drawPalazzoLife(ctx: CanvasRenderingContext2D, running: DockerContainer[], frame: number) {
  const px = PIXEL_W - 92;
  const phase = Math.floor(frame / 6) % 6;
  ctx.fillStyle = PALETTE.smoke;
  ctx.fillRect(px + pw - 12, py - 14 - phase, 4, 2);
  ctx.fillRect(px + pw - 10, py - 16 - phase, 2, 2);
  for (const [i, { id, name, image, status, ports }] of running.slice(0, COLS * ROWS).entries()) {
    const { x, y } = windowAt(i);
    addScenicHit({
      key: `cont:${id}`, x: x - 2, y: y - 1, w: 9, h: 12,
      lines: [
        name || id, image, status,
        ports.slice(0, 2).map((p) => `${p.host_port ?? "·"}→${p.container_port}/${p.proto}`).join(" ") || "no exposed ports"
      ]
    });
  }
}

/** Warm air over a palazzo with many running containers. */
export function drawHeatShimmer(
  ctx: CanvasRenderingContext2D,
  running: number,
  frame: number
) {
  if (running < 3) return;
  const px = PIXEL_W - 92;
  // Wavy heat distortion overlay
  for (let dy = 0; dy < ph; dy++) {
    const wave = Math.round(Math.sin((dy + frame * 0.2) * 0.5) * 1.5);
    const alpha = 0.05 * (running / 10);
    ctx.fillStyle = `rgba(255,200,150,${alpha.toFixed(3)})`;
    ctx.fillRect(px + wave, py + dy, pw, 1);
  }
}
