import { LANTERN } from "./beam";
import { mixColor } from "./colors";
import { isDark, type TimeOfDay } from "./daylight";
import { addScenicHit } from "./hits";
import { PALETTE, ZONE } from "./palette";

/** The tower, from the gallery down: a white and red band in turn, each a little wider than the one above */
const BANDS = 5;
const BAND_H = 10;

/** The lighthouse on its rock, which is the sign of the harbour. Its lamp shines through the glass at `LANTERN`. */
export function drawLighthouse(ctx: CanvasRenderingContext2D, frame: number, tod: TimeOfDay) {
  const { x: cx, y: lamp } = LANTERN;
  const dark = isDark(tod);
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = dark ? mixColor(color, "#0a1534", 0.42) : color;
    ctx.fillRect(cx + x, y, w, h);
  };
  const waterLine = ZONE.waterTop + 4;
  // The rock
  for (const [half, up, color] of [[19, 0, "#3a3030"], [16, 3, "#463a38"], [13, 5, "#554744"]] as const) {
    box(-half, waterLine - up, 2 * half, 3, color);
    box(-half + 1, waterLine - up, 2 * half - 5, 1, "#75645f");
  }
  for (const [x, up, w] of [[-15, 1, 4], [7, 1, 5], [-6, 3, 3], [10, 4, 2]]) box(x, waterLine - up + 1, w, 1, "#1a1414");
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = -19; i <= 19; i += 2) if ((i + Math.floor(frame / 6)) % 4 === 0) ctx.fillRect(cx + i, waterLine + 2, 1, 1);

  const gallery = lamp + 6;
  const baseY = waterLine - 5;
  for (let y = gallery; y < baseY; y++) {
    const band = Math.floor((y - gallery) / BAND_H);
    const half = 5 + Math.floor((y - gallery) / 16);
    const [light, plain, shade] = band % 2 ? ["#f0685c", "#d3473d", "#9c2d2a"] : ["#ffffff", "#f3ecd8", "#c3b8a2"];
    box(-half, y, 2 * half, 1, plain);
    box(-half, y, 2, 1, light);
    box(half - 3, y, 3, 1, shade);
  }
  for (const y of [gallery + 13, gallery + 33]) {
    box(-1, y, 3, 5, "#2b211c");
    ctx.fillStyle = dark ? PALETTE.windowGlow : "#5a7386";
    ctx.fillRect(cx, y + 1, 1, 3);
  }
  box(-3, baseY - 8, 6, 8, "#3a2516");
  box(-2, baseY - 7, 4, 7, "#7a4a2c");
  // The gallery with its railing
  box(-9, gallery - 1, 18, 2, "#2b211c");
  box(-7, gallery + 1, 14, 1, "#5b4a40");
  for (let x = -9; x <= 8; x += 4) box(x, gallery - 4, 1, 3, "#2b211c");
  box(-9, gallery - 5, 18, 1, "#2b211c");
  // The lantern room, whose lamp is lit whenever it has something to shine on, and all night
  box(-5, lamp - 5, 10, 10, "#2b211c");
  ctx.fillStyle = "#ffd98a";
  ctx.fillRect(cx - 4, lamp - 4, 8, 8);
  ctx.fillStyle = "#fffbe6";
  ctx.fillRect(cx - 2, lamp - 3, 4, 6);
  box(-1, lamp - 5, 1, 1, "#2b211c");
  for (const [half, up] of [[7, 6], [6, 7], [5, 8], [4, 9], [2, 10], [1, 12]]) box(-half, lamp - up, 2 * half, 1, up === 6 ? "#9c2d2a" : "#d3473d");
  box(-1, lamp - 11, 2, 1, "#d3473d");
  box(0, lamp - 17, 1, 5, "#2b211c");
  if (dark) {
    for (const [r, alpha] of [[17, 0.1], [11, 0.18]]) {
      ctx.fillStyle = `rgba(255,214,130,${alpha})`;
      for (let dy = -r; dy <= r; dy++) {
        const half = Math.round(Math.sqrt((r + 0.4) ** 2 - dy * dy));
        ctx.fillRect(cx - half, lamp + dy, 2 * half, 1);
      }
    }
  }
  // Lighthouse keeper at base on rocks, waving slowly
  const wave = Math.floor(frame / 24) % 2;
  const kx = cx + 11;
  const ky = baseY - 1;
  // Body
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(kx, ky - 3, 2, 3);
  // Head
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(kx, ky - 5, 2, 2);
  // Cap (yellow rain hat)
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(kx - 1, ky - 6, 4, 1);
  // Legs
  ctx.fillStyle = "#241a10";
  ctx.fillRect(kx, ky, 1, 1);
  ctx.fillRect(kx + 1, ky, 1, 1);
  // Waving arm
  if (wave === 0) {
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(kx + 2, ky - 4, 1, 1);
    ctx.fillRect(kx + 3, ky - 5, 1, 1);
  } else {
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(kx + 2, ky - 3, 1, 1);
  }
  // Pirate parrot on shoulder (sometimes)
  if (new Date().getDate() % 5 === 0) {
    ctx.fillStyle = "#39ff14";
    ctx.fillRect(kx - 1, ky - 7, 1, 2);
    ctx.fillStyle = "#ff4060";
    ctx.fillRect(kx - 1, ky - 6, 1, 1);
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(kx - 2, ky - 6, 1, 1);
    addScenicHit({
      key: "parrot",
      x: kx - 3,
      y: ky - 8,
      w: 4,
      h: 4,
      lines: ["the keeper's parrot", "squawks at gulls"]
    });
  }
  addScenicHit({
    key: "keeper",
    x: kx - 2,
    y: ky - 7,
    w: 7,
    h: 9,
    lines: ["faithful keeper of the lamp", "waves to passing ships"]
  });
  addScenicHit({
    key: "lighthouse", x: cx - 9, y: lamp - 17, w: 18, h: waterLine - lamp + 17,
    lines: ["lighthouse", "shines on what you choose", "or on who needs you"]
  });
}
