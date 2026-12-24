import { addScenicHit } from "./hits";
import { PIXEL_H, PIXEL_W } from "./palette";
import { bellTower, type Building } from "./skyline";

// What the harbour shows only on certain days, or at a certain hour.

export function drawUFO(ctx: CanvasRenderingContext2D, frame: number) {
  if (new Date().getHours() !== 3) return;
  const x = (frame * 1.5) % (PIXEL_W + 60) - 30;
  const y = 40 + Math.sin(frame * 0.04) * 4;
  // Saucer body
  ctx.fillStyle = "#9ab2cd";
  ctx.fillRect(x - 5, y, 10, 2);
  ctx.fillRect(x - 7, y + 1, 14, 1);
  // Dome
  ctx.fillStyle = "#a8e0ff";
  ctx.fillRect(x - 2, y - 2, 4, 2);
  // Lights
  ctx.fillStyle = (frame >> 2) % 2 === 0 ? "#ff4060" : "#39ff14";
  ctx.fillRect(x - 5, y + 2, 1, 1);
  ctx.fillRect(x + 4, y + 2, 1, 1);
  // Tractor beam
  ctx.fillStyle = "rgba(57,255,20,0.18)";
  ctx.fillRect(Math.floor(x) - 2, Math.floor(y) + 3, 5, 14);
  addScenicHit({
    key: "ufo",
    x: Math.floor(x) - 8,
    y: Math.floor(y) - 3,
    w: 16,
    h: 8,
    label: "UFO",
    lines: ["unidentified", "floating object", "3 AM visitor"]
  });
}

export function drawHolidayDecor(ctx: CanvasRenderingContext2D, frame: number) {
  const d = new Date();
  const m = d.getMonth();
  const day = d.getDate();
  // Christmas (December)
  if (m === 11) {
    // Snow particles
    for (let i = 0; i < 120; i++) {
      const x = (i * 47 + frame * 0.8) % PIXEL_W;
      const y = (i * 19 + frame * 1.4) % PIXEL_H;
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillRect(x, y, 1, 1);
    }
    // Reindeer flying across sky once per cycle
    const phase = (frame * 0.6) % (PIXEL_W + 80);
    const rx = phase - 40;
    if (rx > -30 && rx < PIXEL_W + 20) {
      ctx.fillStyle = "#ff4060";
      ctx.fillRect(Math.floor(rx), 40, 1, 1);
      ctx.fillStyle = "#8a5a2c";
      ctx.fillRect(Math.floor(rx) + 1, 40, 4, 2);
      ctx.fillRect(Math.floor(rx) + 5, 39, 3, 1);
    }
  }
  // Halloween
  if (m === 9 && day === 31) {
    const ghostX = (frame * 0.5) % (PIXEL_W + 40) - 20;
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillRect(Math.floor(ghostX), 100, 6, 6);
    ctx.fillStyle = "#241a10";
    ctx.fillRect(Math.floor(ghostX) + 1, 102, 1, 1);
    ctx.fillRect(Math.floor(ghostX) + 4, 102, 1, 1);
  }
}

export function drawPirateFlag(ctx: CanvasRenderingContext2D, front: Building[]) {
  if (new Date().getDate() !== 13) return;
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (!cathedral) return;
  const { x: tx, top: towerTop } = bellTower(cathedral);
  // Flag pole next to spire
  ctx.fillStyle = "#241a10";
  ctx.fillRect(tx + 11, towerTop - 16, 1, 8);
  // Flag (black)
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(tx + 12, towerTop - 16, 7, 4);
  // Skull
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(tx + 14, towerTop - 15, 3, 2);
  // Eye sockets
  ctx.fillStyle = "#1a1410";
  ctx.fillRect(tx + 14, towerTop - 15, 1, 1);
  ctx.fillRect(tx + 16, towerTop - 15, 1, 1);
  // Crossbones (X)
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(tx + 13, towerTop - 13, 1, 1);
  ctx.fillRect(tx + 17, towerTop - 13, 1, 1);
}

export function drawFireworks(ctx: CanvasRenderingContext2D, frame: number) {
  const d = new Date();
  // NYE Dec 31 after 21:00 OR Jan 1 before 01:00
  const isNYE = (d.getMonth() === 11 && d.getDate() === 31 && d.getHours() >= 21) ||
                (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() < 1);
  if (!isNYE) return;
  const colors = ["#ff4060", "#ffde3c", "#39ff14", "#00f5ff", "#b464ff"];
  for (let b = 0; b < 3; b++) {
    const burstCycle = 180;
    const burstSeed = Math.floor((frame + b * 60) / burstCycle);
    const burstPhase = (frame + b * 60) % burstCycle;
    if (burstPhase > 90) continue;
    const cx = ((burstSeed * 173 + b * 89) % (PIXEL_W - 80)) + 40;
    const cy = 30 + ((burstSeed * 41) % 50);
    const t = burstPhase / 90;
    const color = colors[(burstSeed + b) % colors.length];
    const r = t * 22;
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r + t * t * 6;
      const alpha = (1 - t);
      ctx.fillStyle = color.replace(")", `,${alpha.toFixed(2)})`).replace("#", "rgba(").replace(/^(rgba\()(.)(.)(.)(.)(.)(.)$/, "$1$2$3,$4$5,$6$7");
      // simpler: skip alpha mixing; use plain color
      ctx.fillStyle = color;
      if (alpha > 0.4) ctx.fillRect(Math.floor(px), Math.floor(py), 1, 1);
    }
  }
}
