import type { PortState } from "../state";
import type { Berth } from "./berths";
import { colorOf } from "./bitmaps";
import { parseColor } from "./colors";
import { drawPlate, lampAt } from "./plate";
import type { TooltipColors } from "./tooltips";
import { LARGE, SMALL } from "./vessel";

/** What a lamp does to the dark around it */
interface Light {
  ink: string;
  /** From 0 to 1, at this moment */
  strength: number;
  /** Whoever needs somebody is seen from afar, and lies in a path of light on the water. Who is well has a small glow. */
  isFar: boolean;
}

/** Thirty of them are a second. */
const [OCCULTING, DARK, HALVES] = [120, 15, 90];

/**
 * The light of a berth. Only two of them change: the red one dips for half a second every four, and the amber one of a
 * server on its way is as long bright as dim. Where nothing may move, both burn steadily.
 */
function lightOf({ state, tick, berth }: Berth, still: boolean): Light | undefined {
  const beat = still ? 0 : tick + berth * 11;
  switch (state) {
    case "taken": return { ink: "var(--bad)", strength: beat % OCCULTING < OCCULTING - DARK ? 1 : 0.35, isFar: true };
    case "missing": return { ink: "var(--accent)", strength: 1, isFar: true };
    case "starting": return { ink: "var(--accent)", strength: beat % HALVES < HALVES / 2 ? 1 : 0.4, isFar: false };
    case "connected": return { ink: "var(--ok)", strength: 1, isFar: false };
    case "leftover": return { ink: "var(--wreck)", strength: 1, isFar: false };
  }
}

const inkOf = (ink: string, alpha: number) => `rgba(${parseColor(colorOf(ink)).join(",")},${alpha.toFixed(2)})`;

function drawDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.round(Math.sqrt((r + 0.4) ** 2 - dy * dy));
    ctx.fillRect(x - half, y + dy, 2 * half + 1, 1);
  }
}

/** The glow around a lamp in the dark, in steps */
export function drawGlow(ctx: CanvasRenderingContext2D, berth: Berth, still: boolean) {
  const light = lightOf(berth, still);
  if (!light) return;
  const { x, y } = lampAt(berth);
  const scale = berth.size === SMALL ? 0.5 : 1;
  for (const [r, alpha] of light.isFar ? [[24, 0.12], [17, 0.2], [11, 0.4]] : [[9, 0.25]]) drawDisc(ctx, x, y, Math.round(r * scale), inkOf(light.ink, alpha * light.strength));
}

/** The path of its light on the water below it, in broken strokes that are wider and fainter further out */
export function drawGleam(ctx: CanvasRenderingContext2D, berth: Berth, still: boolean) {
  const light = lightOf(berth, still);
  if (!light?.isFar) return;
  const { x } = lampAt(berth);
  for (let dy = 0; dy < 34; dy += 2) {
    const sway = Math.round(Math.sin((dy + berth.tick * 0.3) * 0.5) * (1 + dy / 14));
    const wide = 7 + Math.round(dy / 4) + (dy * 7 + berth.berth) % 4;
    ctx.fillStyle = inkOf(light.ink, 0.75 * light.strength * (1 - dy / 36));
    ctx.fillRect(x - Math.floor(wide / 2) + sway, Math.round(berth.y) + LARGE.hull + dy, wide, 1);
  }
}

/** The port and the state of whoever has the berth, or of the berth itself */
export function drawState(ctx: CanvasRenderingContext2D, berth: Berth, still: boolean, colors?: TooltipColors, shade?: number) {
  drawPlate(ctx, berth, colors ? 1 : lightOf(berth, still)?.strength ?? 1, colors, shade);
}
