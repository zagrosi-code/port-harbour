import type { WeatherKind } from "../types";
import { addScenicHit } from "./hits";
import { PALETTE, PIXEL_W, ZONE } from "./palette";
import { alongQuay, standOf } from "./places";
import type { Building } from "./skyline";
import { walk } from "./walk";

export function drawMailman(ctx: CanvasRenderingContext2D, frame: number) {
  // Mailman walking the seawall, blue suit + sack
  const x = alongQuay(50 + Math.floor(walk(frame * 0.12, 540).along));
  const y = ZONE.seawallTop;
  const bob = Math.floor(frame / 6) % 2;
  // Body (navy blue uniform)
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(x, y - 5 - bob, 2, 3);
  // Head + cap
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 7 - bob, 2, 2);
  ctx.fillStyle = "#1a3a78";
  ctx.fillRect(x - 1, y - 8 - bob, 4, 1);
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x, y - 1, 1, 1);
    ctx.fillRect(x + 1, y, 1, 1);
  } else {
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 1, y - 1, 1, 1);
  }
  // Mail sack
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x + 2, y - 4 - bob, 3, 3);
  ctx.fillStyle = "#fffbe6";
  ctx.fillRect(x + 3, y - 3 - bob, 1, 1);
  addScenicHit({
    key: "mailman",
    x: x - 2,
    y: y - 9,
    w: 8,
    h: 10,
    lines: ["delivering mail", "to every dock"]
  });
}

export function drawWorkers(ctx: CanvasRenderingContext2D, frame: number, buildings: number) {
  const count = Math.min(6, Math.max(2, Math.floor(buildings / 3)));
  for (let i = 0; i < count; i++) {
    const speed = 0.2 + (i % 3) * 0.1; // slower for hover
    const x = 20 + Math.floor(walk(frame * speed + i * 100, PIXEL_W - 40).along);
    const y = ZONE.seawallTop;
    drawWorker(ctx, x, y, frame, i);
  }
  // Stationary fishermen at fixed spots, casting lines into water.
  for (const [i, who] of (["fisherman", "secondFisherman", "thirdFisherman"] as const).entries()) {
    drawFisherman(ctx, standOf(who), ZONE.seawallTop, frame, i);
  }
}

function drawWorker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  idx: number
) {
  const bob = Math.floor(frame / 5) % 2;
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x, y - 1, 1, 2);
    ctx.fillRect(x + 1, y - 2, 1, 1);
  } else {
    ctx.fillRect(x, y - 2, 1, 1);
    ctx.fillRect(x + 1, y - 1, 1, 2);
  }
  // Body shirt
  const shirts = [PALETTE.workerShirt, PALETTE.workerRed, PALETTE.workerYellow];
  ctx.fillStyle = shirts[idx % shirts.length];
  ctx.fillRect(x, y - 5 - bob, 2, 3);
  // Head
  ctx.fillStyle = PALETTE.workerSkin;
  ctx.fillRect(x, y - 7 - bob, 2, 2);
  // Hat
  ctx.fillStyle = idx % 2 === 0 ? PALETTE.workerRed : PALETTE.workerYellow;
  ctx.fillRect(x - 1, y - 8 - bob, 4, 1);
  // Box carry
  if (idx % 2 === 1) {
    ctx.fillStyle = "#8a5a2c";
    ctx.fillRect(x + 2, y - 4 - bob, 3, 3);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(x + 2, y - 4 - bob, 3, 1);
  }
}

function drawFisherman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  idx: number
) {
  const cast = Math.floor(frame / 60) % 2; // periodic cast cycle
  // Legs
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(x, y - 1, 1, 2);
  ctx.fillRect(x + 1, y - 1, 1, 2);
  // Body
  ctx.fillStyle = idx === 0 ? "#3a5a78" : idx === 1 ? "#5a3a3a" : "#3a4a3a";
  ctx.fillRect(x, y - 5, 2, 3);
  // Head
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 7, 2, 2);
  // Hat (wide-brim)
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x - 1, y - 8, 4, 1);
  ctx.fillRect(x, y - 9, 2, 1);
  // Rod
  ctx.fillStyle = "#3a2516";
  const rodAngle = cast === 0 ? -1 : 1;
  for (let r = 1; r <= 6; r++) {
    ctx.fillRect(x + 2 + r, y - 6 + r * rodAngle, 1, 1);
  }
  // Line going down to water
  const rodTipX = x + 8;
  const rodTipY = y - 6 + 6 * rodAngle;
  const bobberY = ZONE.waterTop + 6;
  // Sway the line tip with wave
  const sway = 2 + Math.round(Math.sin(frame * 0.05 + idx));
  ctx.fillStyle = "rgba(36,26,16,0.7)";
  for (let row = rodTipY + 1; row < bobberY; row++) {
    ctx.fillRect(rodTipX + Math.round(sway * (row - rodTipY) / (bobberY - rodTipY)), row, 1, 1);
  }
  // Bobber on water surface
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(rodTipX + sway, bobberY, 1, 1);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(rodTipX + sway, bobberY + 1, 1, 1);
  // Hit
  addScenicHit({
    key: `fisherman_${idx}`,
    x: x - 2,
    y: y - 10,
    w: 8,
    h: 11,
    lines: ["a patient fisherman", "waiting for nibbles", "rod creaks softly"]
  });
}

export function drawUmbrellas(
  ctx: CanvasRenderingContext2D,
  weather: WeatherKind,
  frame: number
) {
  if (weather !== "rain" && weather !== "storm") return;
  // Add 3 figures w/ umbrellas walking the seawall.
  for (let i = 0; i < 3; i++) {
    const x = 40 + Math.floor(walk(frame * 0.15 + i * 200, PIXEL_W - 80).along);
    const y = ZONE.seawallTop;
    // Figure
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x, y - 4, 2, 4);
    // Umbrella dome
    const colors = ["#e25c66", "#3a5a78", "#5fa371"];
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x - 2, y - 8, 6, 2);
    ctx.fillRect(x - 1, y - 9, 4, 1);
    // Handle
    ctx.fillStyle = "#241a10";
    ctx.fillRect(x + 1, y - 6, 1, 2);
  }
}

export function drawSailors(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  // A sailor with a stack of crates, in front of the first and the third building.
  for (let i = 0; i < 2; i++) {
    const b = front[i * 2];
    if (!b) continue;
    const cx = b.x + Math.floor(b.width * 0.5);
    const y = ZONE.seawallTop;
    // Sailor
    const bob = Math.floor(frame / 12) % 2;
    ctx.fillStyle = "#3a5a78";
    ctx.fillRect(cx, y - 4 - bob, 2, 3);
    ctx.fillStyle = "#e2b692";
    ctx.fillRect(cx, y - 6 - bob, 2, 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cx, y - 7 - bob, 2, 1);
    // Crate stack on seawall (3 crates)
    ctx.fillStyle = "#8a5a2c";
    ctx.fillRect(cx + 3, y - 3, 4, 3);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(cx + 3, y - 3, 4, 1);
    ctx.fillStyle = "#8a5a2c";
    ctx.fillRect(cx + 4, y - 6, 3, 3);
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(cx + 4, y - 6, 3, 1);
  }
}

export function drawOldManAndPigeons(ctx: CanvasRenderingContext2D, frame: number) {
  const x = standOf("oldMan");
  const baseY = ZONE.seawallTop;
  // Bench
  ctx.fillStyle = "#5a3a1c";
  ctx.fillRect(x - 4, baseY - 3, 12, 1);
  ctx.fillRect(x - 4, baseY - 1, 1, 2);
  ctx.fillRect(x + 7, baseY - 1, 1, 2);
  // Old man sitting
  ctx.fillStyle = "#3a2c2a";
  ctx.fillRect(x, baseY - 6, 3, 3);
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, baseY - 8, 3, 2);
  // Hat
  ctx.fillStyle = "#3a2c1c";
  ctx.fillRect(x - 1, baseY - 9, 5, 1);
  // Pigeons (3 little blobs that hop)
  const hop = Math.floor(frame / 30) % 2;
  ctx.fillStyle = "#5a5a5a";
  ctx.fillRect(x + 5, baseY - 1 - hop, 2, 1);
  ctx.fillRect(x + 9, baseY - 1, 2, 1);
  ctx.fillRect(x - 2, baseY - 1 - (1 - hop), 2, 1);
  addScenicHit({
    key: "oldman",
    x: x - 2,
    y: baseY - 10,
    w: 14,
    h: 10,
    lines: ["feeds the pigeons", "every dusk"]
  });
}

export function drawChildren(ctx: CanvasRenderingContext2D, frame: number) {
  // Tag chase: chaser (red) follows tagger (blue) with slight lag. Roles flip every 20 seconds.
  const from = alongQuay(240);
  const { along, direction } = walk(frame * 0.3, alongQuay(460) - from);
  const role = Math.floor(frame / 600) % 2;
  const y = ZONE.seawallTop;
  const bob = Math.floor(frame / 6) % 2;
  const kidA = from + Math.floor(along);
  const kidB = kidA - direction * 12; // chaser 12px behind
  drawChild(ctx, kidA, y, bob, role === 0 ? "#e25c66" : "#3a5a78");
  drawChild(ctx, kidB, y, 1 - bob, role === 0 ? "#3a5a78" : "#e25c66");
  // Exclamation when close
  if ((frame % 40) < 20) {
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(kidA + 1, y - 9, 1, 2);
    ctx.fillRect(kidA + 1, y - 11, 1, 1);
  }
}

function drawChild(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bob: number,
  shirt: string
) {
  ctx.fillStyle = shirt;
  ctx.fillRect(x, y - 4 - bob, 2, 2);
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 6 - bob, 2, 2);
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x, y - 1, 1, 1);
  ctx.fillRect(x + 1, y - 1, 1, 1);
}
