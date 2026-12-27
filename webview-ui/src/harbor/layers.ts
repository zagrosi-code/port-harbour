import type { DockerContainer, ThemeKind } from "../types";
import { drawBackdrop } from "./backdrop";
import { drawTown } from "./buildings";
import { readTowerClock, type TowerClock } from "./cathedral";
import { isDark, type SkyPalette, type TimeOfDay } from "./daylight";
import { drawDistantSkyline } from "./distantTown";
import { putInLight } from "./light";
import { drawPalazzo } from "./palazzo";
import { PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";
import { drawQuay } from "./quay";
import type { Building } from "./skyline";
import { paintWater } from "./water";

/** A canvas that is painted again only when its key changes. */
function createLayer() {
  let canvas: HTMLCanvasElement | undefined;
  let painted: string | undefined;
  return (look: string, paint: (ctx: CanvasRenderingContext2D) => void) => {
    const key = `${PIXEL_W}|${PIXEL_H}|${SKY_TOP}|${look}`;
    canvas ??= document.createElement("canvas");
    const ctx = key === painted ? null : canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      painted = key;
      // A canvas that is given a size forgets its picture and all of its settings.
      canvas.width = PIXEL_W;
      canvas.height = PIXEL_H - SKY_TOP;
      ctx.translate(0, -SKY_TOP);
      paint(ctx);
    }
    return canvas;
  };
}

/** The parts of the picture that stay still for minutes: the sky, the town, the quay and the water. */
export function createStillLayers() {
  const [paintSky, paintTown, paintQuay, paintSea] = [createLayer(), createLayer(), createLayer(), createLayer()];
  let facades: { of?: Building[]; key: string } = { key: "" };
  let shown: TowerClock | undefined;

  return (
    buildings: Building[], running: DockerContainer[], stopped: DockerContainer[], sky: SkyPalette, tod: TimeOfDay, theme: ThemeKind, still: boolean
  ) => {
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
    // The sky interpolates each minute before a day/night transition, and changes with the weather.
    const areLampsLit = isDark(tod);
    const light = `${tod}|${sky.skyHigh}|${sky.skyLow}|${theme}`;
    return {
      skyLayer: paintSky(light, (ctx) => drawBackdrop(ctx, sky)),
      townLayer: paintTown(`${light}|${time}|${running.length}|${stopped.length}|${facades.key}`, (ctx) => {
        drawDistantSkyline(ctx, theme, sky.windowGlowChance);
        drawTown(ctx, buildings, { sky, theme, clock, areLampsLit });
        drawPalazzo(ctx, running.length, stopped.length, areLampsLit);
        putInLight(ctx, sky);
      }),
      quayLayer: paintQuay(`${light}|${facades.key}`, (ctx) => {
        drawQuay(ctx, buildings.filter((b) => !b.back));
        putInLight(ctx, sky);
      }),
      waterLayer: paintSea(light, (ctx) => paintWater(ctx, sky))
    };
  };
}
