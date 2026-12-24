import { addScenicHit } from "./hits";
import { PIXEL_H, PIXEL_W, type TimeOfDay, ZONE } from "./palette";

export function drawSeaSerpent(ctx: CanvasRenderingContext2D, frame: number) {
  // Rare sea serpent: humps surface for 4 seconds every 3 minutes
  const cycle = 1800;
  const phase = frame % cycle;
  if (phase > 120) return;
  const seed = Math.floor(frame / cycle);
  if (seed % 3 !== 0) return;
  const baseX = 220 + (seed * 53) % 200;
  const baseY = ZONE.waterTop + 60;
  ctx.fillStyle = "#2a4a3a";
  // 3 humps
  for (let i = 0; i < 3; i++) {
    const hx = baseX + i * 14;
    const hy = baseY - Math.sin(phase * 0.06 + i) * 2;
    for (let dx = 0; dx < 8; dx++) {
      const h = Math.floor(Math.sin((dx / 8) * Math.PI) * 4);
      ctx.fillRect(hx + dx, hy - h, 1, h + 1);
    }
  }
  // Head (rears up at start)
  if (phase < 60) {
    const headT = phase / 60;
    const hx = baseX - 6;
    const hy = baseY - 8 - headT * 6;
    ctx.fillStyle = "#2a4a3a";
    ctx.fillRect(hx, hy, 5, 3);
    ctx.fillRect(hx + 1, hy - 1, 3, 1);
    // Eye
    ctx.fillStyle = "#ff4060";
    ctx.fillRect(hx + 1, hy + 1, 1, 1);
  }
  addScenicHit({
    key: "serpent",
    x: baseX - 8,
    y: baseY - 12,
    w: 50,
    h: 16,
    label: "Sea serpent",
    lines: ["ancient leviathan", "rises from deep"]
  });
}

export function drawMessageInBottle(ctx: CanvasRenderingContext2D, frame: number) {
  // Floating bottle drifts slowly across far water.
  const span = PIXEL_W + 60;
  const phase = (frame * 0.08) % span;
  const x = -20 + phase;
  const y = ZONE.waterTop + 60 + Math.sin(frame * 0.05) * 1;
  if (x < -10 || x > PIXEL_W) return;
  // Bottle body (glass green)
  ctx.fillStyle = "#3a7a4a";
  ctx.fillRect(x, y, 6, 3);
  ctx.fillStyle = "#5fa371";
  ctx.fillRect(x, y, 6, 1);
  // Neck
  ctx.fillStyle = "#3a7a4a";
  ctx.fillRect(x + 6, y + 1, 2, 1);
  // Cork
  ctx.fillStyle = "#8a5a2c";
  ctx.fillRect(x + 8, y + 1, 1, 1);
  // Highlight
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fillRect(x + 1, y, 1, 1);
  addScenicHit({
    key: "bottle",
    x: Math.floor(x) - 1,
    y: Math.floor(y) - 1,
    w: 11,
    h: 5,
    label: "Message in a bottle",
    lines: ["obicham te muti"]
  });
}

export function drawWhale(ctx: CanvasRenderingContext2D, frame: number) {
  // Rare whale spout in distant water (far horizon area)
  const cycle = 1800;
  const phase = frame % cycle;
  if (phase > 240) return;
  const x = 380 + Math.sin(frame * 0.003) * 30;
  const y = ZONE.waterTop + 4;
  // Body hump
  ctx.fillStyle = "#3a4a5a";
  ctx.fillRect(Math.floor(x) - 4, y, 8, 1);
  ctx.fillRect(Math.floor(x) - 2, y - 1, 4, 1);
  // Spout
  if (phase < 80) {
    const sh = phase / 3;
    ctx.fillStyle = "rgba(220,235,245,0.7)";
    ctx.fillRect(Math.floor(x), y - sh, 1, sh);
    ctx.fillRect(Math.floor(x) - 1, y - sh - 2, 3, 2);
  }
  addScenicHit({
    key: "whale",
    x: Math.floor(x) - 6,
    y: y - 18,
    w: 12,
    h: 22,
    label: "Whale",
    lines: ["a passing whale", "spouts hello"]
  });
}

export function drawMermaid(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "goldenHour" && tod !== "dusk") return;
  // On a rock near right side foreground water
  const x = 80;
  const y = ZONE.waterTop + 28;
  // Rock
  ctx.fillStyle = "#3a3030";
  ctx.fillRect(x - 4, y - 1, 9, 3);
  ctx.fillStyle = "#5a4a4a";
  ctx.fillRect(x - 4, y - 1, 9, 1);
  // Tail
  const wag = Math.floor(frame / 20) % 2;
  ctx.fillStyle = "#5fa371";
  ctx.fillRect(x, y - 3, 3, 2);
  ctx.fillRect(x + 3, y - 4 + wag, 2, 2);
  ctx.fillRect(x + 5, y - 5 + wag, 2, 1);
  // Body
  ctx.fillStyle = "#e6c4a8";
  ctx.fillRect(x - 1, y - 5, 3, 2);
  // Hair (long red)
  ctx.fillStyle = "#a64a36";
  ctx.fillRect(x - 2, y - 7, 4, 2);
  ctx.fillRect(x - 1, y - 5, 1, 1);
  ctx.fillRect(x + 2, y - 5, 1, 1);
  addScenicHit({
    key: "mermaid",
    x: x - 4,
    y: y - 8,
    w: 12,
    h: 10,
    label: "Mermaid",
    lines: ["a mermaid sings", "at golden hour"]
  });
}

export function drawSubmarine(ctx: CanvasRenderingContext2D, frame: number) {
  // Very rare: periscope pokes up in far water for 6 seconds every 8 minutes
  const cycle = 3600;
  const phase = frame % cycle;
  if (phase > 180) return;
  const seed = Math.floor(frame / cycle);
  if (seed % 4 !== 0) return;
  const x = 360 + ((seed * 47) % 220);
  const y = ZONE.waterTop + 14;
  // Periscope shaft
  ctx.fillStyle = "#3a4a4c";
  ctx.fillRect(x, y - 6, 1, 6);
  // Eyepiece head
  ctx.fillStyle = "#5a6a6c";
  ctx.fillRect(x - 1, y - 8, 3, 2);
  // Lens glint
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x + 1, y - 7, 1, 1);
  // Wake around periscope
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = -3; i <= 3; i++) {
    if ((i + frame) % 2 === 0) ctx.fillRect(x + i, y, 1, 1);
  }
  addScenicHit({
    key: "submarine",
    x: x - 3,
    y: y - 10,
    w: 8,
    h: 12,
    label: "Submarine",
    lines: ["periscope spotted", "she dives again"]
  });
}

export function drawTreasureChest(ctx: CanvasRenderingContext2D, frame: number) {
  // Very rare hidden treasure chest near seabed.
  const seed = Math.floor(frame / 18000);
  if (seed % 7 !== 0) return;
  const x = 90;
  const y = PIXEL_H - 18;
  ctx.fillStyle = "#5a3a1c";
  ctx.fillRect(x, y, 9, 5);
  ctx.fillStyle = "#a08038";
  ctx.fillRect(x, y, 9, 1);
  ctx.fillRect(x, y + 3, 9, 1);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x + 4, y + 2, 1, 1);
  // Sparkle
  if ((frame % 60) < 30) {
    ctx.fillStyle = "rgba(255,239,200,0.9)";
    ctx.fillRect(x + 8, y - 2, 1, 1);
  }
  addScenicHit({
    key: "treasure",
    x: x - 1,
    y: y - 1,
    w: 11,
    h: 7,
    label: "Treasure",
    lines: ["sunken treasure", "X marks the spot"]
  });
}
