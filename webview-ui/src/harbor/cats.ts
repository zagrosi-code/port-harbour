import { addScenicHit } from "./hits";
import type { Building } from "./skyline";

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
    lines: ["Smudge the grey tabby", "third of the harbour cats"]
  });
}
