import { PIXEL_H, PIXEL_W } from "./palette";
import type { ShipHit } from "./vessel";
import type { Area } from "./view";

// Effects over the whole picture.

const SPOTLIGHT_R = 60;

/** The part of the scene that is lit when the selected vessel does not drift. */
export function litBerth(selectedKey: string | null, hits: ShipHit[]): Area | undefined {
  const home = hits.find((h) => h.key === selectedKey)?.home;
  return home && { x: home.x - SPOTLIGHT_R, y: home.y - SPOTLIGHT_R, w: 2 * SPOTLIGHT_R, h: 2 * SPOTLIGHT_R };
}

/** Darkens everything but the selected vessel. */
export function drawSpotlight(
  ctx: CanvasRenderingContext2D,
  selectedKey: string | null,
  hits: ShipHit[]
) {
  const hit = hits.find((h) => h.key === selectedKey);
  if (!hit) return;
  // Dim everything outside a circular spotlight around hit.
  const cx = hit.x + hit.w / 2;
  const cy = hit.y + hit.h / 2;
  const r = SPOTLIGHT_R;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  // Draw dim layer with a circular hole.
  ctx.beginPath();
  ctx.rect(0, 0, PIXEL_W, PIXEL_H);
  ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
  ctx.fill("evenodd");
  // Glow ring around selected
  ctx.strokeStyle = "rgba(255,233,168,0.7)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawVignette(ctx: CanvasRenderingContext2D) {
  // Soft dark vignette around canvas edges for cinematic feel.
  const grad = ctx.createRadialGradient(
    PIXEL_W / 2, PIXEL_H / 2, PIXEL_W / 3,
    PIXEL_W / 2, PIXEL_H / 2, PIXEL_W / 1.4
  );
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, PIXEL_W, PIXEL_H);
}

/** The look of an old television. */
export function drawCrt(ctx: CanvasRenderingContext2D) {
  // Scanlines
  for (let y = 0; y < PIXEL_H; y += 2) {
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, y, PIXEL_W, 1);
  }
  // Slight tint
  ctx.fillStyle = "rgba(0,255,150,0.04)";
  ctx.fillRect(0, 0, PIXEL_W, PIXEL_H);
  // Curved corner mask (top-left + top-right + bottom-left + bottom-right)
  ctx.fillStyle = "#000";
  const cornerR = 14;
  for (let y = 0; y < cornerR; y++) {
    const x = cornerR - Math.floor(Math.sqrt(cornerR * cornerR - (cornerR - y) * (cornerR - y)));
    ctx.fillRect(0, y, x, 1);
    ctx.fillRect(PIXEL_W - x, y, x, 1);
    ctx.fillRect(0, PIXEL_H - 1 - y, x, 1);
    ctx.fillRect(PIXEL_W - x, PIXEL_H - 1 - y, x, 1);
  }
  // CRT label
  ctx.font = "5px monospace";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(57,255,20,0.5)";
  ctx.fillText("CRT", 6, PIXEL_H - 18);
}
