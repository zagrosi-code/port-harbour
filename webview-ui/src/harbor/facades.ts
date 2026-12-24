import { darken } from "./colors";
import type { SkyPalette } from "./daylight";
import { strHash } from "./hash";
import { PALETTE } from "./palette";
import type { Building } from "./skyline";

export function drawWindowsBack(ctx: CanvasRenderingContext2D, b: Building) {
  // Simpler dimmer windows for background row
  const rows = b.windowRows - 1;
  if (rows < 1) return;
  const cellH = (b.height - 14) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < b.windowCols; c++) {
      const wx = Math.floor(b.x + 3 + c * ((b.width - 6) / b.windowCols));
      const wy = Math.floor(b.topY + 4 + r * cellH);
      ctx.fillStyle = darken(PALETTE.window, 0.2);
      ctx.fillRect(wx, wy, 3, 3);
    }
  }
}

export function drawBalcony(ctx: CanvasRenderingContext2D, b: Building) {
  // Anchor balcony floor JUST BELOW one of the window rows, varied per building.
  const rows = Math.max(2, b.windowRows - 1);
  const hash = strHash(b.process);
  const floor = 1 + (hash % Math.max(1, rows - 1));
  const cellH = (b.height - 14) / rows;
  const winY = Math.floor(b.topY + 4 + floor * cellH);
  const by = winY + 5; // just under window
  const inset = Math.max(3, Math.floor(b.width * 0.1));
  const startX = b.x + inset;
  const endX = b.x + b.width - inset - 1;
  if (endX <= startX) return;
  const w = endX - startX;
  // Floor slab
  ctx.fillStyle = PALETTE.palazzoBalc;
  ctx.fillRect(startX, by, w, 2);
  // Cap stones at edges so balcony reads as bounded to this building
  ctx.fillStyle = darken(PALETTE.palazzoBalc, 0.3);
  ctx.fillRect(startX, by, 1, 2);
  ctx.fillRect(endX - 1, by, 1, 2);
  // Railing posts (every 2 px)
  for (let x = startX + 1; x < endX; x += 2) {
    ctx.fillRect(x, by - 3, 1, 3);
  }
  // Flower pot at one end (alternates side by hash)
  const potRight = (hash >> 8) % 2 === 0;
  const potX = potRight ? endX - 4 : startX + 1;
  ctx.fillStyle = PALETTE.flowerLeaf;
  ctx.fillRect(potX, by - 5, 2, 1);
  ctx.fillStyle = PALETTE.flower;
  ctx.fillRect(potX, by - 6, 2, 1);
}

export function drawWindows(ctx: CanvasRenderingContext2D, b: Building, sky: SkyPalette) {
  const cols = b.windowCols;
  const rows = b.windowRows - 1; // leave ground floor for door
  if (rows < 1) return;
  const padX = 3;
  const padY = 4;
  const innerW = b.width - padX * 2;
  const innerH = b.height - padY - 18;
  const cellW = innerW / cols;
  const cellH = innerH / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = Math.floor(b.x + padX + c * cellW + cellW / 2 - 2);
      const wy = Math.floor(b.topY + padY + r * cellH + cellH / 2 - 3);
      // Frame
      ctx.fillStyle = PALETTE.window;
      ctx.fillRect(wx, wy, 4, 5);
      // Lit window: probability scales with night (windowGlowChance).
      const glowChance = sky.windowGlowChance;
      const slot = (strHash(b.process) + r * 13 + c * 7) % 100;
      const lit = slot < Math.floor(glowChance * 100);
      if (lit) {
        ctx.fillStyle = PALETTE.windowGlow;
        ctx.fillRect(wx + 1, wy + 1, 2, 3);
      }
      if (b.hasShutters) {
        const sc = (strHash(b.process) >> 2) % 2 === 0
          ? PALETTE.windowShutter
          : PALETTE.windowShutterRed;
        ctx.fillStyle = sc;
        ctx.fillRect(wx - 1, wy, 1, 5);
        ctx.fillRect(wx + 4, wy, 1, 5);
      }
    }
  }
}

export function drawDoor(ctx: CanvasRenderingContext2D, b: Building) {
  const dx = b.x + Math.floor(b.width / 2) - 2;
  const dy = b.baseY - 8;
  ctx.fillStyle = PALETTE.doorDark;
  ctx.fillRect(dx, dy, 4, 8);
  // Arch top
  ctx.fillRect(dx + 1, dy - 1, 2, 1);
}

export function drawFlowers(ctx: CanvasRenderingContext2D, b: Building) {
  // Window boxes: pick one window row, attach planter beneath each window
  const cols = b.windowCols;
  const rows = b.windowRows - 1;
  if (rows < 1) return;
  const padX = 3;
  const padY = 4;
  const innerW = b.width - padX * 2;
  const innerH = b.height - padY - 18;
  const cellW = innerW / cols;
  const cellH = innerH / rows;
  const hash = strHash(b.process);
  const boxRow = 1 + (hash % Math.max(1, rows - 1));
  for (let c = 0; c < cols; c++) {
    const wx = Math.floor(b.x + padX + c * cellW + cellW / 2 - 2);
    const wy = Math.floor(b.topY + padY + boxRow * cellH + cellH / 2 - 3) + 5;
    if (wx + 3 > b.x + b.width - 2) continue;
    // Planter
    ctx.fillStyle = PALETTE.flowerLeaf;
    ctx.fillRect(wx, wy, 4, 1);
    // Flower buds
    ctx.fillStyle = PALETTE.flower;
    ctx.fillRect(wx, wy - 1, 1, 1);
    ctx.fillRect(wx + 2, wy - 1, 1, 1);
    ctx.fillStyle = PALETTE.flowerLeaf;
    ctx.fillRect(wx + 1, wy - 1, 1, 1);
    ctx.fillRect(wx + 3, wy - 1, 1, 1);
  }
}

export function drawLaundry(ctx: CanvasRenderingContext2D, b: Building) {
  if (b.height < 30 || b.width < 24) return;
  // Hang laundry on a horizontal rope between row of windows
  const rows = b.windowRows - 1;
  if (rows < 2) return;
  const hash = strHash(b.process);
  const cellH = (b.height - 14 - 4) / rows;
  const ropeRow = 1 + (hash % Math.max(1, rows - 1));
  const ly = Math.floor(b.topY + 4 + ropeRow * cellH) - 3;
  const startX = b.x + 3;
  const endX = b.x + b.width - 3;
  // Rope
  ctx.fillStyle = "rgba(36,26,16,0.6)";
  ctx.fillRect(startX, ly, endX - startX, 1);
  // Hanging items spaced
  const colors = PALETTE.laundry;
  const itemCount = Math.max(2, Math.floor((endX - startX) / 6));
  for (let i = 0; i < itemCount; i++) {
    const lx = startX + 2 + Math.floor(i * ((endX - startX - 2) / Math.max(1, itemCount - 1)));
    if (lx + 2 > endX) break;
    ctx.fillStyle = colors[(hash + i) % colors.length];
    ctx.fillRect(lx, ly + 1, 2, 3);
    // Clothes-peg dot on rope
    ctx.fillStyle = "#241a10";
    ctx.fillRect(lx, ly, 1, 1);
  }
}
