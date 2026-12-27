import { PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";
import { drawPixelText } from "./pixelText";

// Effects over the whole picture.

/** The look of an old television. */
export function drawCrt(ctx: CanvasRenderingContext2D) {
  // Scanlines
  for (let y = SKY_TOP; y < PIXEL_H; y += 2) {
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, y, PIXEL_W, 1);
  }
  // Slight tint
  ctx.fillStyle = "rgba(0,255,150,0.04)";
  ctx.fillRect(0, SKY_TOP, PIXEL_W, PIXEL_H - SKY_TOP);
  // Curved corner mask (top-left + top-right + bottom-left + bottom-right)
  ctx.fillStyle = "#000";
  const cornerR = 14;
  for (let y = 0; y < cornerR; y++) {
    const x = cornerR - Math.floor(Math.sqrt(cornerR * cornerR - (cornerR - y) * (cornerR - y)));
    ctx.fillRect(0, SKY_TOP + y, x, 1);
    ctx.fillRect(PIXEL_W - x, SKY_TOP + y, x, 1);
    ctx.fillRect(0, PIXEL_H - 1 - y, x, 1);
    ctx.fillRect(PIXEL_W - x, PIXEL_H - 1 - y, x, 1);
  }
  drawPixelText(ctx, "CRT", 6, PIXEL_H - 18, "rgba(57,255,20,0.5)");
}
