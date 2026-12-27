import { discover } from "./discoveries";
import { hitAt } from "./hits";
import { SKY_TOP } from "./palette";
import type { Point } from "./pointer";
import type { Sight } from "./sights";
import { berthLines, drawScenicTooltip, drawSightTooltip, drawTooltip, type TooltipColors } from "./tooltips";
import type { ShipHit } from "./vessel";
import type { Area } from "./view";

/** Says what is under the mouse, or else what the keyboard is on. Scenery found this way is a discovery. */
export function describe(ctx: CanvasRenderingContext2D, { ships, point, sight, now, seen, colors }: {
  ships: ShipHit[];
  point: Point | null;
  sight?: Sight;
  now?: number;
  seen: () => Area | undefined;
  colors?: TooltipColors;
}) {
  const { shipHit, scenic } = point ? hitAt(ships, point.x, point.y) : {};
  if (!shipHit && !scenic && !sight) return;
  ctx.save();
  ctx.translate(0, -SKY_TOP);
  if (point && shipHit) drawTooltip(ctx, point.x, point.y, berthLines(shipHit, now), seen(), colors);
  else if (point && scenic) drawScenicTooltip(ctx, point.x, point.y, scenic, seen(), colors);
  else if (sight) drawSightTooltip(ctx, sight, seen(), colors);
  ctx.restore();
  if (scenic) discover(scenic.key);
  else if (sight && !shipHit && sight.kind !== "Vessels") discover(sight.key);
}
