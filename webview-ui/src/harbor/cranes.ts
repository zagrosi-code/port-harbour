import type { Conn } from "../types";
import { drawPixelText } from "./pixelText";
import { PALETTE, ZONE } from "./palette";
import { type Building, ownerOf } from "./skyline";

const constructionEffects: { proc: string; startT: number }[] = [];

/**
 * Puts a crane over the house of every process that was not there before. Returns the processes for the next time. One whose
 * house only finds room in a wider window is not new.
 */
export function markNewProcesses(listenConns: Conn[], previous: ReadonlySet<string> | null) {
  const processes = new Set(listenConns.map(ownerOf));
  if (previous) {
    for (const proc of processes) {
      if (!previous.has(proc)) constructionEffects.push({ proc, startT: performance.now() });
    }
  }
  return processes;
}

export function drawConstructionCranes(ctx: CanvasRenderingContext2D, front: Building[], still: boolean, lit: (color: string) => string) {
  const now = performance.now();
  const DURATION = 8000;
  for (let i = constructionEffects.length - 1; i >= 0; i--) {
    if (now - constructionEffects[i].startT > DURATION) constructionEffects.splice(i, 1);
  }
  for (const eff of constructionEffects) {
    const b = front.find((bb) => bb.process === eff.proc);
    if (!b) continue;
    const t = still ? 0.5 : (now - eff.startT) / DURATION;
    const fade = t > 0.85 ? (1 - (t - 0.85) / 0.15) : 1;
    const cx = b.x + Math.floor(b.width / 2);
    // Crane sits at seawall edge, towering up into sky
    const baseY = ZONE.seawallTop;
    const mastH = 36;
    const armSwing = Math.sin(t * Math.PI * 4) * 6;
    // Base footing
    ctx.fillStyle = lit("#3a2516");
    ctx.fillRect(cx - 2, baseY - 2, 5, 2);
    // Mast (vertical, lattice pattern)
    ctx.fillStyle = lit("#ffde3c");
    ctx.fillRect(cx, baseY - mastH, 1, mastH);
    ctx.fillRect(cx + 2, baseY - mastH, 1, mastH);
    // Lattice X bars every 4px
    ctx.fillStyle = lit("#a37a2e");
    for (let y = baseY - mastH + 4; y < baseY - 2; y += 4) {
      ctx.fillRect(cx, y, 3, 1);
    }
    // Counterweight at top
    ctx.fillStyle = lit("#3a2516");
    ctx.fillRect(cx - 1, baseY - mastH, 5, 2);
    // Operator cab
    ctx.fillStyle = lit("#ffde3c");
    ctx.fillRect(cx - 2, baseY - mastH + 2, 7, 3);
    ctx.fillStyle = lit(PALETTE.window);
    ctx.fillRect(cx, baseY - mastH + 3, 2, 1);
    // Arm
    ctx.fillStyle = lit("#ffde3c");
    ctx.fillRect(cx + 2 + Math.round(armSwing), baseY - mastH + 6, 16, 1);
    ctx.fillRect(cx + 2 + Math.round(armSwing), baseY - mastH + 7, 16, 1);
    // Hook line + hook
    ctx.fillStyle = lit("#241a10");
    const hookX = cx + Math.round(armSwing) + 14;
    const hookDrop = 10 + Math.floor((t * 60) % 10);
    ctx.fillRect(hookX, baseY - mastH + 8, 1, hookDrop);
    ctx.fillRect(hookX - 1, baseY - mastH + 8 + hookDrop, 3, 1);
    // Flash label
    if (fade > 0.4) {
      drawPixelText(ctx, "NEW", cx - 8, baseY - mastH - 8, `rgba(255,222,60,${fade.toFixed(2)})`);
    }
  }
}
