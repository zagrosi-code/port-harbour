import { ZONE } from "./palette";
import { standOf } from "./places";
import { COAT, drawLantern } from "./pilot";
import { bellTower, type Building } from "./skyline";
import type { Pixel } from "./vessel";

type MasterPhase =
  | "idle"
  | "to_door"
  | "in_door"
  | "from_door"
  | "to_path"
  | "throw"
  | "kiss"
  | "fainted"
  | "rising"
  | "returning";

/** Where the harbour master is in his story. A click on the princess begins it. */
const portMaster: { phase: MasterPhase; phaseStart: number } = {
  phase: "idle",
  phaseStart: 0
};

export function triggerPortMasterRomance() {
  if (portMaster.phase !== "idle") return;
  portMaster.phase = "to_door";
  portMaster.phaseStart = performance.now();
}

/**
 * In a still harbour he does not walk, and is at once where he was going. As long as a server is on its way he looks out
 * for it with a lantern, unless he is in love.
 */
export function drawPortMaster(
  ctx: CanvasRenderingContext2D,
  front: Building[],
  frame: number,
  still: boolean,
  isAwaiting: boolean
) {
  const y = ZONE.seawallTop;
  const cathedral = front.find((b) => b.isCathedralAnchor);
  if (isAwaiting && (!cathedral || portMaster.phase === "idle")) {
    drawLookout(ctx, y, frame);
    return;
  }
  if (!cathedral) return;
  const tower = bellTower(cathedral);
  // Mikaela's window
  const windowX = tower.x + 6;
  const windowY = tower.top + 25;
  // Stop short of directly under cathedral so bouquet visibly arcs across.
  const pathX = windowX + 40;
  // He buys the flowers in the first building that is not the cathedral.
  const doorBldg = front.find((b) => !b.isCathedralAnchor) ?? front[0];
  const doorX = doorBldg.x + Math.floor(doorBldg.width / 2);
  const now = performance.now();
  const t = now - portMaster.phaseStart;

  const advance = (next: MasterPhase) => {
    portMaster.phase = next;
    portMaster.phaseStart = now;
  };
  /** Where he is on a walk of so many milliseconds, after which the next phase begins. */
  const walk = (from: number, to: number, duration: number, next: MasterPhase) => {
    const f = Math.min(1, t / duration);
    if (f >= 1) advance(next);
    return still ? to : from + (to - from) * f;
  };
  /** How long something has been in the air. */
  const flight = (duration: number) => still ? duration / 2 : t;

  // His usual post, near the lighthouse. Only as a lookout does he stand where the jukebox does not hide him.
  const post = standOf("jukebox");
  let x = post;
  let bouquet = false;
  let fainted = false;
  let facingRight = true;
  let hidden = false;

  switch (portMaster.phase) {
    case "idle":
      break;
    case "to_door":
      x = walk(post, doorX, 2800, "in_door");
      facingRight = doorX > post;
      break;
    case "in_door":
      x = doorX;
      hidden = true;
      if (t > 1400) advance("from_door");
      break;
    case "from_door":
      x = doorX;
      bouquet = true;
      facingRight = pathX > doorX;
      if (t > 600) advance("to_path");
      break;
    case "to_path":
      x = walk(doorX, pathX, 2800, "throw");
      bouquet = true;
      facingRight = pathX > doorX;
      break;
    case "throw":
      x = pathX;
      bouquet = false; // released
      drawBouquetArc(ctx, pathX, y, windowX, windowY, flight(1400));
      if (t > 1400) advance("kiss");
      break;
    case "kiss":
      x = pathX;
      drawHeartFall(ctx, pathX, y, windowX, windowY + 3, flight(2200));
      if (t > 2200) advance("fainted");
      break;
    case "fainted":
      x = pathX;
      fainted = true;
      // Floating "♥" above fainted master
      if (still || (frame >> 3) % 2 === 0) {
        ctx.fillStyle = "#e25c66";
        ctx.fillRect(x - 1, y - 8, 1, 1);
        ctx.fillRect(x + 2, y - 8, 1, 1);
        ctx.fillRect(x, y - 9, 3, 1);
        ctx.fillRect(x, y - 7, 1, 1);
        ctx.fillRect(x + 2, y - 7, 1, 1);
        ctx.fillRect(x + 1, y - 6, 1, 1);
      }
      if (t > 2200) advance("rising");
      break;
    case "rising":
      x = pathX;
      // partial stand
      fainted = !still && t < 400;
      if (t > 900) advance("returning");
      break;
    case "returning":
      x = walk(pathX, post, 3600, "idle");
      facingRight = post > pathX;
      break;
  }

  if (!hidden) drawMasterSprite(ctx, Math.floor(x), y, frame, bouquet, fainted, facingRight);
}

function drawLookout(ctx: CanvasRenderingContext2D, y: number, frame: number) {
  const x = standOf("lookout");
  drawMasterSprite(ctx, x, y, frame, false, false, true);
  const pixel: Pixel = (left, top, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + left, y + top, w, h);
  };
  // His arm, and what he holds up
  pixel(2, -5, 1, 1, COAT.background);
  drawLantern(pixel, 3, -14, 11, frame, true);
}

function drawMasterSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  frame: number,
  bouquet: boolean,
  fainted: boolean,
  facingRight: boolean
) {
  if (fainted) {
    // Lying down (horizontal)
    ctx.fillStyle = COAT.background;
    ctx.fillRect(x - 2, y - 1, 5, 1);
    ctx.fillStyle = "#e2b692"; // skin (head)
    ctx.fillRect(x + 3, y - 1, 1, 1);
    // Hat fell off
    ctx.fillStyle = "#3a2516";
    ctx.fillRect(x - 1, y, 2, 1);
    // Stars (dazed)
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(x, y - 4, 1, 1);
    ctx.fillRect(x + 2, y - 5, 1, 1);
    return;
  }
  const bob = Math.floor(frame / 5) % 2;
  // Legs
  ctx.fillStyle = "#241a10";
  if (bob === 0) {
    ctx.fillRect(x, y, 1, 1);
    ctx.fillRect(x + 1, y - 1, 1, 1);
  } else {
    ctx.fillRect(x, y - 1, 1, 1);
    ctx.fillRect(x + 1, y, 1, 1);
  }
  // Coat (navy blue, gold-trimmed = master uniform)
  ctx.fillStyle = COAT.background;
  ctx.fillRect(x, y - 5 - bob, 2, 3);
  // Gold trim
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x, y - 4 - bob, 1, 1);
  ctx.fillRect(x + 1, y - 3 - bob, 1, 1);
  // Head
  ctx.fillStyle = "#e2b692";
  ctx.fillRect(x, y - 7 - bob, 2, 2);
  // Captain's hat (bicorne style)
  ctx.fillStyle = "#1a1a3c";
  ctx.fillRect(x - 1, y - 8 - bob, 4, 1);
  ctx.fillStyle = "#ffde3c";
  ctx.fillRect(x, y - 9 - bob, 2, 1);
  // Bouquet held forward
  if (bouquet) {
    const bx = facingRight ? x + 2 : x - 2;
    ctx.fillStyle = "#5fa371";
    ctx.fillRect(bx, y - 4 - bob, 1, 2);
    // Flowers
    ctx.fillStyle = "#e25c66";
    ctx.fillRect(bx - 1, y - 6 - bob, 1, 1);
    ctx.fillRect(bx + 1, y - 6 - bob, 1, 1);
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(bx, y - 7 - bob, 1, 1);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(bx + 1, y - 5 - bob, 1, 1);
  }
}

function drawBouquetArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  t: number
) {
  const T = 1400;
  const k = Math.min(1, t / T);
  const arcX = x + (targetX - x) * k;
  const arcY = (y - 7) + (targetY - (y - 7)) * k - Math.sin(k * Math.PI) * 16;
  // Spinning bouquet: rotate flower colors via phase
  const spin = Math.floor(t / 60) % 4;
  const ax = Math.floor(arcX);
  const ay = Math.floor(arcY);
  ctx.fillStyle = "#5fa371";
  ctx.fillRect(ax, ay, 1, 2);
  const colors = ["#e25c66", "#ffde3c", "#ffffff", "#b464ff"];
  // Petals positioned by spin phase
  const positions = [
    [-1, -2], [1, -2], [0, -3], [-1, -1], [1, -1], [0, -4]
  ];
  for (let i = 0; i < positions.length; i++) {
    const [dx, dy] = positions[(i + spin) % positions.length];
    ctx.fillStyle = colors[(i + spin) % colors.length];
    ctx.fillRect(ax + dx, ay + dy, 1, 1);
  }
}

function drawHeartFall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  startX: number,
  startY: number,
  t: number
) {
  const T = 2200;
  const k = Math.min(1, t / T);
  const easeK = k * k;
  const hx = startX + (x - startX) * easeK;
  const hy = startY + (y - 8 - startY) * easeK + Math.sin(k * Math.PI * 2) * 2;
  // Pixel heart
  ctx.fillStyle = "#e25c66";
  ctx.fillRect(Math.floor(hx) - 1, Math.floor(hy), 1, 1);
  ctx.fillRect(Math.floor(hx) + 1, Math.floor(hy), 1, 1);
  ctx.fillRect(Math.floor(hx), Math.floor(hy) + 1, 3, 1);
  ctx.fillRect(Math.floor(hx) + 1, Math.floor(hy) + 2, 1, 1);
  // Sparkle trail
  if (k < 0.9) {
    ctx.fillStyle = "rgba(255,222,60,0.6)";
    ctx.fillRect(Math.floor(hx) + 2, Math.floor(hy) - 1, 1, 1);
  }
}
