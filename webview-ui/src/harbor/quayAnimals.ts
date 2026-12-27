import { addScenicHit } from "./hits";
import { ZONE } from "./palette";
import { alongQuay } from "./places";
import { walk } from "./walk";

export function drawDolly(ctx: CanvasRenderingContext2D, frame: number) {
  // Pomeranian trotting along seawall (slow gait so users can hover).
  const from = alongQuay(80);
  const { along, direction: facing } = walk(frame * 0.18, alongQuay(520) - from);
  const x = from + Math.floor(along);
  const y = ZONE.seawallTop;
  const bob = Math.floor(frame / 6) % 2;
  // Body fluffy (cream)
  ctx.fillStyle = "#f5e3b8";
  ctx.fillRect(x, y - 3, 5, 3);
  // Fluff hint
  ctx.fillStyle = "#fff2cf";
  ctx.fillRect(x, y - 3, 1, 1);
  ctx.fillRect(x + 4, y - 3, 1, 1);
  // Head
  ctx.fillStyle = "#f5e3b8";
  const headX = x + (facing > 0 ? 4 : 0);
  ctx.fillRect(headX, y - 5, 2, 2);
  // Ears (pointed)
  ctx.fillStyle = "#c9a55c";
  ctx.fillRect(headX, y - 6, 1, 1);
  ctx.fillRect(headX + 1, y - 6, 1, 1);
  // Eye
  ctx.fillStyle = "#241a10";
  ctx.fillRect(headX + (facing > 0 ? 1 : 0), y - 4, 1, 1);
  // Nose
  ctx.fillRect(headX + (facing > 0 ? 2 : -1), y - 4, 1, 1);
  // Curly tail
  const tailX = x - (facing > 0 ? 1 : -5);
  ctx.fillRect(tailX, y - 4, 1, 1);
  ctx.fillRect(tailX + (facing > 0 ? -1 : 1), y - 5, 1, 1);
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x + 1, y, 1, 1);
    ctx.fillRect(x + 3, y, 1, 1);
  } else {
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 4, y, 1, 1);
  }
  // Bouncing red ball ahead of Dolly
  const ballX = x + facing * 10;
  const ballBounce = Math.round(Math.abs(Math.sin(frame * 0.12)) * 6);
  const by = y - 2 - ballBounce;
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(ballX, by, 2, 2);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(ballX, by, 1, 1);
  addScenicHit({
    key: "dolly",
    x: x - 1,
    y: y - 7,
    w: 8,
    h: 9,
    lines: ["Dolly the Pomeranian", "chasing her ball", "very good girl"]
  });
}

export function drawCrabs(ctx: CanvasRenderingContext2D, frame: number) {
  // Two crabs scuttling along TOP of seawall stone capstone.
  for (let i = 0; i < 2; i++) {
    const from = alongQuay(60 + i * 280);
    const x = from + Math.floor(walk(frame * 0.25 + i * 200, alongQuay(140 + i * 280) - from).along);
    const y = ZONE.seawallTop + 1; // sits on the stone top
    // Body
    ctx.fillStyle = "#c97a72";
    ctx.fillRect(x, y, 3, 1);
    // Legs (alternate)
    const legPhase = Math.floor(frame / 5) % 2;
    ctx.fillStyle = "#7a3a30";
    if (legPhase === 0) {
      ctx.fillRect(x - 1, y + 1, 1, 1);
      ctx.fillRect(x + 3, y + 1, 1, 1);
    } else {
      ctx.fillRect(x, y + 1, 1, 1);
      ctx.fillRect(x + 2, y + 1, 1, 1);
    }
    // Claws (tucked tight, no overshoot above)
    ctx.fillStyle = "#c97a72";
    ctx.fillRect(x - 1, y, 1, 1);
    ctx.fillRect(x + 3, y, 1, 1);
  }
}
