import type { TimeOfDay } from "./daylight";
import { addScenicHit } from "./hits";
import { across } from "./places";
import { bellTower, type Building } from "./skyline";

export function drawOwl(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night" && tod !== "dusk") return;
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (!cathedral) return;
  const tower = bellTower(cathedral);
  // Owl perched in belfry arch
  const ox = tower.x + 3;
  const oy = tower.top + 8;
  const blink = (frame % 200) < 6;
  ctx.fillStyle = "#5a3a28";
  ctx.fillRect(ox, oy, 3, 3);
  // Eyes
  ctx.fillStyle = blink ? "#5a3a28" : "#ffde3c";
  ctx.fillRect(ox, oy, 1, 1);
  ctx.fillRect(ox + 2, oy, 1, 1);
  // Beak
  ctx.fillStyle = "#241a10";
  ctx.fillRect(ox + 1, oy + 1, 1, 1);
  addScenicHit({
    key: "owl",
    x: ox - 1,
    y: oy - 1,
    w: 5,
    h: 5,
    lines: ["wise owl watches", "from cathedral belfry"]
  });
}

export function drawBat(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night") return;
  const x = (across(320) + Math.sin(frame * 0.02) * across(200)) | 0;
  const y = 70 + Math.round(Math.sin(frame * 0.07) * 10);
  const flap = Math.floor(frame / 5) % 2;
  ctx.fillStyle = "#1a1410";
  if (flap === 0) {
    ctx.fillRect(x - 2, y, 1, 1);
    ctx.fillRect(x + 2, y, 1, 1);
    ctx.fillRect(x, y, 1, 1);
  } else {
    ctx.fillRect(x - 3, y + 1, 1, 1);
    ctx.fillRect(x + 3, y + 1, 1, 1);
    ctx.fillRect(x, y, 1, 1);
  }
}
