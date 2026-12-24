import { clientTotal, type ThemeKind } from "../types";
import { darken, desat, lighten } from "./colors";
import type { SkyPalette } from "./daylight";
import { strHash } from "./hash";
import { addScenicHit } from "./hits";
import { PALETTE, THEMES } from "./palette";
import { bellTower, type Building } from "./skyline";

export function drawBuilding(ctx: CanvasRenderingContext2D, b: Building, sky: SkyPalette, theme: ThemeKind) {
  const ambient = sky.ambient;
  const nightDarken = (1 - ambient) * 0.45;
  const rawWall = b.back ? desat(b.wallColor, 0.45) : b.wallColor;
  const wall = nightDarken > 0 ? darken(rawWall, nightDarken) : rawWall;
  ctx.fillStyle = wall;
  ctx.fillRect(b.x, b.topY, b.width, b.height);
  // Side shading
  ctx.fillStyle = darken(wall, 0.1);
  ctx.fillRect(b.x, b.topY, 1, b.height);
  ctx.fillStyle = lighten(wall, 0.07);
  ctx.fillRect(b.x + b.width - 1, b.topY, 1, b.height);

  // Stepped facade: random shallow setback near top for some buildings
  if (!b.back && b.height > 50 && (strHash(b.process) >> 8) % 3 === 0) {
    const setbackH = 8;
    const setbackInset = 4;
    ctx.fillStyle = darken(wall, 0.05);
    ctx.fillRect(b.x + setbackInset, b.topY, b.width - setbackInset * 2, setbackH);
  }

  drawRoof(ctx, b, theme);

  if (b.isCathedralAnchor) drawCathedral(ctx, b);

  if (!b.back) {
    drawWindows(ctx, b, sky);
    drawDoor(ctx, b);
    if (b.hasBalcony) drawBalcony(ctx, b);
    if (b.hasFlowers) drawFlowers(ctx, b);
    if (b.hasLaundry) drawLaundry(ctx, b);
  } else {
    drawWindowsBack(ctx, b);
  }
}

function drawRoof(ctx: CanvasRenderingContext2D, b: Building, theme: ThemeKind) {
  const eaveY = b.topY - 2;
  const wall = b.back ? desat(b.wallColor, 0.45) : b.wallColor;
  const roofColor = b.back ? desat(b.roofColor, 0.35) : b.roofColor;
  ctx.fillStyle = roofColor;
  ctx.fillRect(b.x - 1, eaveY, b.width + 2, 2);

  if (b.roof === "flat") {
    // Cornice line + roof terrace fence
    ctx.fillStyle = THEMES[theme].roofTrim;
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
    ctx.fillStyle = THEMES[theme].roofTrim;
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
    ctx.fillStyle = THEMES[theme].roofTrim;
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
  if (theme === "tokyo" && !b.back && b.height > 50) {
    const hash = strHash(b.process);
    const sx = b.x + b.width - 3;
    const colors = ["#ff00aa", "#00f5ff", "#ffde3c", "#39ff14"];
    const sc = colors[hash % colors.length];
    const segments = 4;
    const segH = Math.floor((b.height - 20) / segments);
    for (let s = 0; s < segments; s++) {
      ctx.fillStyle = sc;
      ctx.fillRect(sx, b.topY + 8 + s * segH, 2, segH - 2);
      // Bracket
      ctx.fillStyle = "#1a1a3c";
      ctx.fillRect(sx, b.topY + 8 + s * segH + segH - 3, 2, 1);
    }
  }
}

function drawCathedral(ctx: CanvasRenderingContext2D, b: Building) {
  // Big bell tower rising from this building's roof.
  const { x: tx, top: towerTop, height: towerH } = bellTower(b);
  // Body
  ctx.fillStyle = PALETTE.towerWall;
  ctx.fillRect(tx, towerTop, 12, towerH);
  ctx.fillStyle = darken(PALETTE.towerWall, 0.08);
  ctx.fillRect(tx, towerTop, 1, towerH);
  ctx.fillStyle = lighten(PALETTE.towerWall, 0.06);
  ctx.fillRect(tx + 11, towerTop, 1, towerH);
  // Belfry arches
  ctx.fillStyle = PALETTE.window;
  ctx.fillRect(tx + 2, towerTop + 6, 3, 6);
  ctx.fillRect(tx + 7, towerTop + 6, 3, 6);
  ctx.fillRect(tx + 3, towerTop + 5, 1, 1);
  ctx.fillRect(tx + 8, towerTop + 5, 1, 1);
  // Two bells, which hang askew when painted in the first 30s of an hour
  const nowDate = new Date();
  if (nowDate.getMinutes() === 0 && nowDate.getSeconds() < 30) {
    const swing = Math.sin(performance.now() * 0.012) * 1.5;
    ctx.fillStyle = "#a08038";
    ctx.fillRect(tx + 3 + Math.round(swing), towerTop + 7, 2, 3);
    ctx.fillRect(tx + 8 + Math.round(swing * -1), towerTop + 7, 2, 3);
  } else {
    ctx.fillStyle = "#a08038";
    ctx.fillRect(tx + 3, towerTop + 8, 2, 2);
    ctx.fillRect(tx + 8, towerTop + 8, 2, 2);
  }
  // Clock face. Its hands show when it was painted.
  ctx.fillStyle = "#fdf6e3";
  ctx.fillRect(tx + 3, towerTop + 16, 6, 6);
  const now = new Date();
  const hour = now.getHours() % 12;
  const minute = now.getMinutes();
  const hourAng = ((hour + minute / 60) / 12) * Math.PI * 2 - Math.PI / 2;
  const minAng = (minute / 60) * Math.PI * 2 - Math.PI / 2;
  const ccx = tx + 6;
  const ccy = towerTop + 19;
  ctx.fillStyle = "#241a10";
  // Hour hand (short)
  for (let r = 0; r <= 2; r++) {
    ctx.fillRect(
      Math.round(ccx + Math.cos(hourAng) * r),
      Math.round(ccy + Math.sin(hourAng) * r),
      1,
      1
    );
  }
  // Minute hand (long)
  for (let r = 0; r <= 3; r++) {
    ctx.fillRect(
      Math.round(ccx + Math.cos(minAng) * r),
      Math.round(ccy + Math.sin(minAng) * r),
      1,
      1
    );
  }
  // Center dot
  ctx.fillRect(ccx, ccy, 1, 1);
  // Slim window above clock (Mikaela's window)
  ctx.fillStyle = PALETTE.window;
  ctx.fillRect(tx + 4, towerTop + 25, 4, 6);
  // Princess sprite inside window, waving
  drawPrincess(ctx, tx + 4, towerTop + 25);
  // Stained glass rose window at bottom of tower
  const sgx = tx + 1;
  const sgy = towerTop + towerH - 8;
  // Outer dark frame
  ctx.fillStyle = "#241a10";
  ctx.fillRect(sgx, sgy, 10, 6);
  // Colored petals (radial layout)
  const sg: [number, number, string][] = [
    [4, 0, "#ff4060"],
    [5, 0, "#ff4060"],
    [3, 1, "#ffde3c"],
    [4, 1, "#ffde3c"],
    [5, 1, "#ffde3c"],
    [6, 1, "#ffde3c"],
    [2, 2, "#39ff14"],
    [3, 2, "#39ff14"],
    [4, 2, "#ffffff"],
    [5, 2, "#ffffff"],
    [6, 2, "#39ff14"],
    [7, 2, "#39ff14"],
    [2, 3, "#00f5ff"],
    [3, 3, "#00f5ff"],
    [4, 3, "#b464ff"],
    [5, 3, "#b464ff"],
    [6, 3, "#00f5ff"],
    [7, 3, "#00f5ff"],
    [3, 4, "#ff8c28"],
    [4, 4, "#ff8c28"],
    [5, 4, "#ff8c28"],
    [6, 4, "#ff8c28"],
    [4, 5, "#a64a36"],
    [5, 5, "#a64a36"]
  ];
  for (const [dx, dy, c] of sg) {
    ctx.fillStyle = c;
    ctx.fillRect(sgx + dx, sgy + dy, 1, 1);
  }
  // Cornice
  ctx.fillStyle = PALETTE.towerRoof;
  ctx.fillRect(tx - 2, towerTop - 2, 16, 2);
  // Dome
  for (let dy = 1; dy <= 6; dy++) {
    const span = 14 - dy * 2;
    ctx.fillStyle = PALETTE.towerRoof;
    ctx.fillRect(tx - 1 + dy, towerTop - 2 - dy, span, 1);
  }
  // Cross / spire
  ctx.fillStyle = "#241a10";
  ctx.fillRect(tx + 5, towerTop - 13, 2, 4);
  ctx.fillRect(tx + 4, towerTop - 12, 4, 1);
}

function drawPrincess(ctx: CanvasRenderingContext2D, x: number, y: number) {
  // Mikaela: long dark-brown wavy hair, brown eyes, brown blazer.
  const t = Math.floor(performance.now() / 320) % 4;
  // Long hair top + sides (flowing)
  ctx.fillStyle = "#2a1810";
  ctx.fillRect(x, y, 4, 1);
  ctx.fillRect(x - 1, y + 1, 1, 4);
  ctx.fillRect(x, y + 1, 1, 5);
  ctx.fillRect(x + 3, y + 1, 1, 5);
  ctx.fillRect(x + 4, y + 1, 1, 4);
  // Hair highlights (darker brown wave)
  ctx.fillStyle = "#3a2218";
  ctx.fillRect(x, y + 3, 1, 2);
  ctx.fillRect(x + 3, y + 3, 1, 2);
  // Tiara (still a princess)
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x + 1, y - 1, 2, 1);
  ctx.fillRect(x + 1, y - 2, 1, 1);
  // Face
  ctx.fillStyle = "#e6c4a8";
  ctx.fillRect(x + 1, y + 1, 2, 2);
  // Brown eyes
  ctx.fillStyle = "#3a2516";
  ctx.fillRect(x + 1, y + 2, 1, 1);
  ctx.fillRect(x + 2, y + 2, 1, 1);
  // Smile
  ctx.fillStyle = "#7a3a2c";
  ctx.fillRect(x + 1, y + 3, 2, 1);
  // Brown blazer
  ctx.fillStyle = "#5a3a28";
  ctx.fillRect(x, y + 4, 4, 2);
  // Lapel hint
  ctx.fillStyle = "#3a2218";
  ctx.fillRect(x + 1, y + 4, 1, 2);
  ctx.fillRect(x + 2, y + 4, 1, 2);
  // Waving hand
  ctx.fillStyle = "#e6c4a8";
  if (t < 2) {
    ctx.fillRect(x + 5, y + 1, 1, 1);
  } else {
    ctx.fillRect(x + 5, y + 2, 1, 1);
  }
}

function drawWindowsBack(ctx: CanvasRenderingContext2D, b: Building) {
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

function drawBalcony(ctx: CanvasRenderingContext2D, b: Building) {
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

function drawWindows(ctx: CanvasRenderingContext2D, b: Building, sky: SkyPalette) {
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

function drawDoor(ctx: CanvasRenderingContext2D, b: Building) {
  const dx = b.x + Math.floor(b.width / 2) - 2;
  const dy = b.baseY - 8;
  ctx.fillStyle = PALETTE.doorDark;
  ctx.fillRect(dx, dy, 4, 8);
  // Arch top
  ctx.fillRect(dx + 1, dy - 1, 2, 1);
}

function drawFlowers(ctx: CanvasRenderingContext2D, b: Building) {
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

function drawLaundry(ctx: CanvasRenderingContext2D, b: Building) {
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

/** Lets Mikaela's window and every building in the front row be pointed at. */
export function addBuildingHits(front: Building[]) {
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (cathedral) {
    const tower = bellTower(cathedral);
    addScenicHit({
      key: "princess",
      x: tower.x + 1,
      y: tower.top + 24,
      w: 10,
      h: 8,
      lines: ["princess Mikaela", "of the tower", "waving hello"]
    });
  }
  for (const b of front) {
    const clients = clientTotal(b.ports);
    addScenicHit({
      key: `bldg:${b.process}`,
      x: b.x,
      y: b.topY,
      w: b.width,
      h: b.height,
      lines: [
        b.process,
        `${b.ports.length} listening port${b.ports.length === 1 ? "" : "s"}`,
        clients === "1" ? "1 client" : `${clients} clients`,
        `ports: ${b.ports.slice(0, 4).map((p) => p.port).join(" ")}${b.ports.length > 4 ? " …" : ""}`
      ]
    });
  }
}
