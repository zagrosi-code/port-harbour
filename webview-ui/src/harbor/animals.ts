import { addScenicHit } from "./hits";
import { PIXEL_W, type TimeOfDay, ZONE } from "./palette";
import { bellTower, type Building } from "./skyline";
import { walk } from "./walk";

export function drawSpotty(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  const sorted = [...front].sort((a, b) => b.height - a.height);
  const target = sorted.find((b) => !b.isCathedralAnchor);
  if (front.length < 3 || !target) return;
  const rooftopBaseY = target.topY - 2;
  const leapCycle = 360;
  const leapPhase = frame % leapCycle;
  const leaping = leapPhase < 30;
  const leapArc = leaping ? Math.sin((leapPhase / 30) * Math.PI) * 8 : 0;
  const rooftopY = rooftopBaseY - leapArc;
  // Move Spotty to LEFT corner of roof so it doesn't sit on the plaque
  const cx = target.x + 6;
  const tailWag = Math.floor(frame / 16) % 2;
  drawSittingCat(ctx, cx, rooftopY, tailWag, { coat: "#fffaf2", marks: "#1a1410", eyes: "#39ff14" });
  addScenicHit({
    key: "spotty",
    x: cx - 5,
    y: rooftopY - 5,
    w: 10,
    h: 7,
    label: "Spotty",
    lines: ["Spotty the rooftop cat", "watches over harbour", "tail wag: contented"]
  });
}

export function drawTigger(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  if (front.length < 5) return;
  // Orange tabby on different building from Spotty, sit on RIGHT corner of roof
  const target = front[Math.floor(front.length * 0.7)];
  const rooftopY = target.topY - 2;
  const cx = target.x + target.width - 6;
  const tailWag = Math.floor(frame / 20) % 2;
  drawSittingCat(ctx, cx, rooftopY, tailWag, { coat: "#e88c3a", marks: "#a44818", eyes: "#ffde3c" });
  addScenicHit({
    key: "tigger",
    x: cx - 5,
    y: rooftopY - 5,
    w: 10,
    h: 7,
    label: "Tigger",
    lines: ["Tigger the orange cat", "nemesis of Spotty"]
  });
}

function drawSittingCat(
  ctx: CanvasRenderingContext2D,
  cx: number,
  rooftopY: number,
  tailWag: number,
  { coat, marks, eyes }: { coat: string; marks: string; eyes: string }
) {
  // Tail
  ctx.fillStyle = "#241a10";
  ctx.fillRect(cx - 5, rooftopY - 2 - tailWag, 1, 1);
  ctx.fillRect(cx - 4, rooftopY - 1, 1, 1);
  // Body
  ctx.fillStyle = coat;
  ctx.fillRect(cx - 3, rooftopY - 2, 5, 2);
  ctx.fillRect(cx + 2, rooftopY - 3, 2, 2);
  // Spots or stripes
  ctx.fillStyle = marks;
  ctx.fillRect(cx - 2, rooftopY - 2, 1, 1);
  ctx.fillRect(cx, rooftopY - 1, 1, 1);
  ctx.fillRect(cx + 1, rooftopY - 2, 1, 1);
  // Ears
  ctx.fillStyle = coat;
  ctx.fillRect(cx + 2, rooftopY - 4, 1, 1);
  ctx.fillRect(cx + 3, rooftopY - 4, 1, 1);
  // Eyes
  ctx.fillStyle = eyes;
  ctx.fillRect(cx + 2, rooftopY - 3, 1, 1);
  // Legs
  ctx.fillStyle = coat;
  ctx.fillRect(cx - 2, rooftopY, 1, 1);
  ctx.fillRect(cx + 2, rooftopY, 1, 1);
}

export function drawSmudge(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number
) {
  if (front.length < 5) return;
  // 3rd cat on a third rooftop different from Spotty/Tigger
  const sorted = [...front].sort((a, b) => b.height - a.height);
  const target = sorted[2];
  const rooftopY = target.topY - 2;
  const cx = target.x + Math.floor(target.width * 0.3);
  const wave = Math.floor(frame / 24) % 2;
  // Grey body
  ctx.fillStyle = "#7a7a82";
  ctx.fillRect(cx - 2, rooftopY - 2, 4, 2);
  ctx.fillRect(cx + 2, rooftopY - 3, 2, 2);
  // Dark grey patches
  ctx.fillStyle = "#4a4a52";
  ctx.fillRect(cx - 1, rooftopY - 2, 1, 1);
  ctx.fillRect(cx + 1, rooftopY - 1, 1, 1);
  // Tail
  ctx.fillStyle = "#4a4a52";
  ctx.fillRect(cx - 4, rooftopY - 1 - wave, 1, 1);
  // Ears
  ctx.fillStyle = "#7a7a82";
  ctx.fillRect(cx + 2, rooftopY - 4, 1, 1);
  ctx.fillRect(cx + 3, rooftopY - 4, 1, 1);
  // Eyes
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(cx + 2, rooftopY - 3, 1, 1);
  // Legs
  ctx.fillStyle = "#7a7a82";
  ctx.fillRect(cx - 1, rooftopY, 1, 1);
  ctx.fillRect(cx + 2, rooftopY, 1, 1);
  addScenicHit({
    key: "smudge",
    x: cx - 4,
    y: rooftopY - 5,
    w: 10,
    h: 7,
    label: "Smudge",
    lines: ["Smudge the grey tabby", "third of the harbour cats"]
  });
}

export function drawDolly(ctx: CanvasRenderingContext2D, frame: number) {
  // Pomeranian trotting along seawall (slow gait so users can hover).
  const { along, direction: facing } = walk(frame * 0.18, PIXEL_W - 200);
  const x = 80 + Math.floor(along);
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
  const ballBounce = Math.abs(Math.sin(frame * 0.12)) * 6;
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
    label: "Dolly",
    lines: ["Dolly the Pomeranian", "chasing her ball", "very good girl"]
  });
}

export function drawCrabs(ctx: CanvasRenderingContext2D, frame: number) {
  // Two crabs scuttling along TOP of seawall stone capstone.
  for (let i = 0; i < 2; i++) {
    const x = 60 + i * 280 + Math.floor(walk(frame * 0.25 + i * 200, 80).along);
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
    label: "Belfry owl",
    lines: ["wise owl watches", "from cathedral belfry"]
  });
}

export function drawBat(
  ctx: CanvasRenderingContext2D,
  frame: number,
  tod: TimeOfDay
) {
  if (tod !== "night") return;
  const x = (Math.sin(frame * 0.02) * 200 + PIXEL_W / 2) | 0;
  const y = 70 + Math.sin(frame * 0.07) * 10;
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
