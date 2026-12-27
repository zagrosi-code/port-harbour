import type { ThemeKind } from "../types";
import { darken, desat } from "./colors";
import { PALETTE, PIXEL_W, THEMES, ZONE } from "./palette";

/** Where the nearest of these houses end, and the street in front of them begins */
const STREET_TOP = 222;

/** The town behind the houses of the harbour, in the colours of noon. After dark some of its windows are lit. */
export function drawDistantSkyline(ctx: CanvasRenderingContext2D, theme: ThemeKind, glowChance: number) {
  // Four layers. stripH = gap-to-layer-above so each layer's flat baseline
  // bridges to the next, no sky-bleed, no giant flat plate.
  drawSkylineLayer(ctx, theme, glowChance, {
    baseY: 150, minH: 10, maxH: 22, minW: 6, maxW: 14,
    desatAmt: 0.7, roofAmt: 0.6, roofChance: 0.5,
    seed: 2027, towerChance: 0.04, stripH: 6
  });
  drawSkylineLayer(ctx, theme, glowChance, {
    baseY: 172, minH: 16, maxH: 32, minW: 9, maxW: 18,
    desatAmt: 0.5, roofAmt: 0.42, roofChance: 0.7,
    seed: 5101, towerChance: 0.05, stripH: 24
  });
  drawSkylineLayer(ctx, theme, glowChance, {
    baseY: 198, minH: 24, maxH: 46, minW: 12, maxW: 24,
    desatAmt: 0.3, roofAmt: 0.24, roofChance: 0.85,
    seed: 9103, towerChance: 0.06, stripH: 28
  });
  drawSkylineLayer(ctx, theme, glowChance, {
    baseY: STREET_TOP, minH: 38, maxH: 68, minW: 16, maxW: 30,
    desatAmt: 0.15, roofAmt: 0.1, roofChance: 0.95,
    seed: 13507, towerChance: 0.05, stripH: 26
  });
  // The houses of the harbour stand on it. It lies open where there are none.
  ctx.fillStyle = PALETTE.seawallMortar;
  ctx.fillRect(0, STREET_TOP, PIXEL_W, ZONE.seawallTop - STREET_TOP);
}

interface SkylineLayer {
  baseY: number;
  minH: number;
  maxH: number;
  minW: number;
  maxW: number;
  desatAmt: number;
  roofAmt: number;
  roofChance: number;
  seed: number;
  towerChance: number;
  stripH: number;
}

function drawSkylineLayer(ctx: CanvasRenderingContext2D, theme: ThemeKind, glowChance: number, L: SkylineLayer) {
  const palette = THEMES[theme];
  // Solid baseline strip sized to bridge gap between this layer and the one
  // above. Tuned per layer.
  const baselineColor = desat(palette.wallPalette[2], L.desatAmt);
  ctx.fillStyle = baselineColor;
  ctx.fillRect(0, L.baseY - L.stripH, PIXEL_W, L.stripH);

  let x = -4;
  let s = L.seed;
  while (x < PIXEL_W + 4) {
    s = (s * 9301 + 49297) % 233280;
    const r = s / 233280;
    const w = L.minW + Math.floor(r * (L.maxW - L.minW + 1));
    const hVar = (s >> 3) % (L.maxH - L.minH + 1);
    const h = L.minH + hVar;
    const wallIdx = (s >> 1) % palette.wallPalette.length;
    const wall = desat(palette.wallPalette[wallIdx], L.desatAmt);
    const top = L.baseY - h;
    // Body
    ctx.fillStyle = wall;
    ctx.fillRect(x, top, w, h);
    // Side shading
    ctx.fillStyle = darken(wall, 0.06);
    ctx.fillRect(x, top, 1, h);
    // Roof variation: peaked / flat / hipped
    const roofPick = (s >> 5) % 3;
    const roofColor = desat(palette.roof, L.roofAmt);
    if ((s >> 4) % 100 < L.roofChance * 100) {
      ctx.fillStyle = roofColor;
      if (roofPick === 0 && w >= 10) {
        // peaked
        const peakH = Math.min(6, Math.floor(w / 3));
        const cx = x + Math.floor(w / 2);
        for (let dy = 1; dy <= peakH; dy++) {
          const span = w - dy * 2;
          if (span <= 0) break;
          ctx.fillRect(cx - Math.floor(span / 2), top - dy, span, 1);
        }
        ctx.fillRect(x - 1, top, w + 2, 1);
      } else if (roofPick === 1) {
        // flat with cornice
        ctx.fillRect(x - 1, top - 1, w + 2, 2);
      } else {
        // hipped
        const peakH = 3;
        for (let dy = 1; dy <= peakH; dy++) {
          const span = w - dy * 2;
          if (span <= 0) break;
          ctx.fillRect(x + dy, top - dy, span, 1);
        }
        ctx.fillRect(x - 1, top, w + 2, 1);
      }
    }
    // Tiny window dots
    const winRows = Math.max(1, Math.floor(h / 7));
    const winCols = Math.max(1, Math.floor(w / 4));
    for (let wr = 0; wr < winRows; wr++) {
      for (let wc = 0; wc < winCols; wc++) {
        if ((wr * 7 + wc * 3 + (s >> 7)) % 3 !== 0) continue;
        const wx = x + 1 + wc * 4;
        const wy = top + 2 + wr * 7;
        if (wx + 1 >= x + w - 1) continue;
        if (wy + 1 >= L.baseY) continue;
        const lit = (wr * 31 + wc * 17 + (s >> 3)) % 100 < glowChance * 45;
        ctx.fillStyle = lit ? PALETTE.windowGlow : darken(wall, 0.3);
        ctx.fillRect(wx, wy, 1, lit ? 2 : 1);
      }
    }
    // Occasional tower (church spire) in middle/back layers
    if (r < L.towerChance && h > 18) {
      const tw = 4;
      const tx = x + Math.floor(w / 2) - 2;
      const tHeight = 12;
      ctx.fillStyle = desat(PALETTE.towerWall, L.desatAmt);
      ctx.fillRect(tx, top - tHeight, tw, tHeight);
      ctx.fillStyle = desat(PALETTE.towerRoof, L.roofAmt);
      ctx.fillRect(tx - 1, top - tHeight - 2, tw + 2, 2);
      ctx.fillRect(tx, top - tHeight - 4, tw, 2);
      ctx.fillStyle = darken(PALETTE.towerRoof, 0.5);
      ctx.fillRect(tx + 1, top - tHeight - 7, 2, 3);
    }
    x += w - 2;
  }
}
