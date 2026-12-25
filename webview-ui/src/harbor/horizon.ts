import type { DockerImage } from "../types";
import { PIXEL_W, ZONE } from "./palette";

export function drawImagesOnHorizon(
  ctx: CanvasRenderingContext2D,
  images: DockerImage[],
  frame: number
) {
  // Far horizon ships: tiny silhouettes hugging the seawall edge for distance.
  // Limit to top 4 by size + render very small + slow drift.
  if (images.length === 0) return;
  const horizonY = ZONE.waterTop + 1;
  const top = images.slice(0, 4);
  for (let i = 0; i < top.length; i++) {
    const drift = ((frame * 0.08 + i * 160) % (PIXEL_W + 60)) - 30;
    const x = Math.floor(drift);
    if (x < -10 || x > PIXEL_W) continue;
    const size = imageSizeBucket(top[i].size_bytes);
    const w = 5 + size; // 5–9px wide max
    // Tiny dark silhouette
    ctx.fillStyle = "rgba(36,40,56,0.7)";
    ctx.fillRect(x, horizonY, w, 1);
    ctx.fillStyle = "rgba(36,40,56,0.55)";
    ctx.fillRect(x + Math.floor(w / 3), horizonY - 1, Math.max(2, Math.floor(w / 3)), 1);
  }
}

function imageSizeBucket(bytes: number): number {
  if (bytes <= 0) return 1;
  if (bytes < 50 * 1024 * 1024) return 1;
  if (bytes < 250 * 1024 * 1024) return 2;
  if (bytes < 1024 * 1024 * 1024) return 3;
  return 4;
}
