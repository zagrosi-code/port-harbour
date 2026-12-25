import type { ThemeKind } from "../types";
import { drawBackdrop } from "./backdrop";
import { drawBuilding } from "./buildings";
import { readTowerClock, type TowerClock } from "./cathedral";
import type { SkyPalette, TimeOfDay } from "./daylight";
import { PIXEL_H, PIXEL_W } from "./palette";
import type { Building } from "./skyline";

/** A canvas that is painted again only when its key changes. */
function createLayer() {
  let canvas: HTMLCanvasElement | undefined;
  let painted: string | undefined;
  return (key: string, paint: (ctx: CanvasRenderingContext2D) => void) => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = PIXEL_W;
      canvas.height = PIXEL_H;
    }
    const ctx = key === painted ? null : canvas.getContext("2d");
    if (ctx) {
      painted = key;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, PIXEL_W, PIXEL_H);
      paint(ctx);
    }
    return canvas;
  };
}

/** The parts of the picture that stay still for minutes: the backdrop and the buildings. */
export function createStillLayers() {
  const paintBackdrop = createLayer();
  const paintBuildings = createLayer();
  let facades: { of?: Building[]; key: string } = { key: "" };
  let shown: TowerClock | undefined;

  return (buildings: Building[], sky: SkyPalette, tod: TimeOfDay, theme: ThemeKind, still: boolean) => {
    // Every scan brings fresh socket objects, but only buildings that look different are painted again.
    if (facades.of !== buildings) {
      facades = {
        of: buildings,
        key: JSON.stringify(buildings.map((b) => [b.x, b.width, b.height, b.process, b.isCathedralAnchor]))
      };
    }
    // A tower has a clock, so its town is painted once a minute. In between, the princess in it holds still.
    const clock = readTowerClock(still, shown);
    shown = clock;
    const time = buildings.some((b) => b.isCathedralAnchor) ? JSON.stringify(clock) : "";
    // The sky interpolates each minute before a day/night transition.
    const light = `${tod}|${sky.skyHigh}|${theme}`;
    return {
      bgCache: paintBackdrop(light, (ctx) => drawBackdrop(ctx, sky, theme)),
      buildingsCache: paintBuildings(`${light}|${time}|${facades.key}`, (ctx) => {
        for (const b of buildings) drawBuilding(ctx, b, sky, theme, clock);
      })
    };
  };
}
