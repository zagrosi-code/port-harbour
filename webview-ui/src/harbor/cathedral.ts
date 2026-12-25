import { darken, lighten } from "./colors";
import { PALETTE } from "./palette";
import { bellTower, type Building } from "./skyline";

/** What the tower clock shows. */
export interface TowerClock {
  hour: number;
  minute: number;
  /** Whether the bells swing. */
  strikes: boolean;
}

/** The time of day. Where nothing may move by itself, the clock goes on from hour to hour, and its bells hang still. */
export function readTowerClock(still: boolean, last?: TowerClock): TowerClock {
  const now = new Date();
  const hour = now.getHours() % 12;
  const minute = still && last?.hour === hour ? last.minute : now.getMinutes();
  return { hour, minute, strikes: !still && minute === 0 };
}

export function drawCathedral(ctx: CanvasRenderingContext2D, b: Building, { hour, minute, strikes }: TowerClock) {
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
  // Two bells, which hang askew while they swing
  ctx.fillStyle = "#a08038";
  for (const x of [tx + 3, tx + 8]) {
    if (strikes) ctx.fillRect(x - 1, towerTop + 7, 2, 3);
    else ctx.fillRect(x, towerTop + 8, 2, 2);
  }
  // Clock face
  ctx.fillStyle = "#fdf6e3";
  ctx.fillRect(tx + 3, towerTop + 16, 6, 6);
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
