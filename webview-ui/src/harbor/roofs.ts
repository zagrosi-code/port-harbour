import type { ThemeKind } from "../types";
import { darken, desat } from "./colors";
import { strHash } from "./hash";
import { PALETTE, THEMES } from "./palette";
import type { Building } from "./skyline";

export function drawRoof(ctx: CanvasRenderingContext2D, b: Building, theme: ThemeKind, areLampsLit: boolean) {
  const eaveY = b.topY - 2;
  const wall = b.back ? desat(b.wallColor, 0.45) : b.wallColor;
  const roofColor = b.back ? desat(b.roofColor, 0.35) : b.roofColor;
  // Tokyo has neon along its roofs, and signs of it. By day the tubes are grey.
  const neon = theme === "tokyo" && !b.back ? (areLampsLit ? PALETTE.neon[strHash(b.process) % PALETTE.neon.length] : "#5d6478") : undefined;
  const trim = neon ?? THEMES[theme].roofTrim;
  ctx.fillStyle = roofColor;
  ctx.fillRect(b.x - 1, eaveY, b.width + 2, 2);

  if (b.roof === "flat") {
    // Cornice line + roof terrace fence
    ctx.fillStyle = trim;
    ctx.fillRect(b.x - 1, eaveY + 2, b.width + 2, 1);
    ctx.fillStyle = darken(wall, 0.18);
    ctx.fillRect(b.x + 1, eaveY - 2, b.width - 2, 2);
    // Tiny rooftop railing dots
    for (let i = 2; i < b.width - 2; i += 3) {
      ctx.fillRect(b.x + i, eaveY - 3, 1, 1);
    }
  } else if (b.roof === "peaked") {
    // Triangle peak from eave up
    const peakH = Math.min(10, Math.max(5, b.width / 6));
    const cx = b.x + Math.floor(b.width / 2);
    for (let dy = 1; dy <= peakH; dy++) {
      const span = b.width - dy * 2;
      if (span <= 0) break;
      ctx.fillStyle = roofColor;
      ctx.fillRect(cx - Math.floor(span / 2), eaveY - dy, span, 1);
    }
    ctx.fillStyle = trim;
    ctx.fillRect(b.x - 1, eaveY + 2, b.width + 2, 1);
  } else {
    // Hipped: trapezoidal
    const peakH = 5;
    for (let dy = 1; dy <= peakH; dy++) {
      const inset = dy;
      const span = b.width - inset * 2;
      if (span <= 0) break;
      ctx.fillStyle = roofColor;
      ctx.fillRect(b.x + inset, eaveY - dy, span, 1);
    }
    ctx.fillStyle = trim;
    ctx.fillRect(b.x - 1, eaveY + 2, b.width + 2, 1);
  }

  // Chimney
  if (!b.back && (strHash(b.process) >> 6) % 2 === 0) {
    const cx = b.x + Math.floor(b.width * 0.7);
    const cyTop = eaveY - 6;
    ctx.fillStyle = wall;
    ctx.fillRect(cx, cyTop, 3, 5);
    ctx.fillStyle = THEMES[theme].roofTrim;
    ctx.fillRect(cx, cyTop - 1, 3, 1);
  }
  // Scandinavian: dusting of snow on top of every roof
  if (theme === "scandinavian" && !b.back) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(b.x - 1, eaveY - 1, b.width + 2, 1);
    if (b.roof === "peaked" && b.width >= 10) {
      const peakH = Math.min(6, Math.floor(b.width / 3));
      const cx = b.x + Math.floor(b.width / 2);
      for (let dy = 1; dy <= peakH; dy++) {
        const span = b.width - dy * 2;
        if (span <= 0) break;
        ctx.fillRect(cx - Math.floor(span / 2), eaveY - dy - 1, span, 1);
      }
    }
  }
  // Tokyo: neon vertical sign strip on building side
  if (neon && b.height > 50) {
    const sx = b.x + b.width - 3;
    const segments = 4;
    const segH = Math.floor((b.height - 20) / segments);
    for (let s = 0; s < segments; s++) {
      ctx.fillStyle = neon;
      ctx.fillRect(sx, b.topY + 8 + s * segH, 2, segH - 2);
      // Bracket
      ctx.fillStyle = "#1a1a3c";
      ctx.fillRect(sx, b.topY + 8 + s * segH + segH - 3, 2, 1);
    }
  }
}
