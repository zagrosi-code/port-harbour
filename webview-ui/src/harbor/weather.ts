import type { WeatherKind } from "../types";
import { mixColor, parseColor } from "./colors";
import type { SkyPalette } from "./daylight";
import { PIXEL_H, PIXEL_W, ZONE } from "./palette";

export function drawWeather(
  ctx: CanvasRenderingContext2D,
  frame: number,
  w: WeatherKind,
  sky: SkyPalette,
  still: boolean
) {
  if (w === "clear") return;
  if (w === "rain" || w === "storm") {
    // Diagonal rain streaks (count tuned for perf)
    const density = w === "storm" ? 120 : 60;
    ctx.fillStyle = "rgba(180,200,220,0.55)";
    for (let i = 0; i < density; i++) {
      const x = (i * 37 + frame * 6) % PIXEL_W;
      const y = (i * 19 + frame * 14) % PIXEL_H;
      ctx.fillRect(x, y, 1, 3);
    }
    // Ripple rings on water
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const rx = (i * 73 + frame * 11) % PIXEL_W;
      const ry = ZONE.waterTop + 12 + (i * 17) % 60;
      const r = ((frame + i * 9) % 32) / 4;
      if (r < 1) continue;
      ctx.beginPath();
      ctx.ellipse(rx, ry, r, r * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (w === "storm" && !still) {
      // Random lightning flash
      if ((frame % 240) < 4) {
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillRect(0, 0, PIXEL_W, PIXEL_H);
        // Bolt
        ctx.fillStyle = "rgba(255,255,200,0.95)";
        const bx = 100 + ((frame * 13) % 400);
        let y = 0;
        let x = bx;
        for (let k = 0; k < 18; k++) {
          ctx.fillRect(x, y, 2, 6);
          y += 6;
          x += ((k % 2) === 0 ? -3 : 3);
        }
      }
    }
  }
  if (w === "fog") {
    // Volumetric mist: many drifting horizontal wisps at varied y/alpha/speed.
    const baseColor = mixColor(sky.skyLow, "#ffffff", 0.7);
    const [fr, fg, fb] = parseColor(baseColor);
    // Two drifting density layers (was 3)
    for (let layer = 0; layer < 2; layer++) {
      const speed = 0.15 + layer * 0.18;
      for (let i = 0; i < 60; i++) {
        const baseY = 70 + ((i * 13 + layer * 37) % (PIXEL_H - 80));
        const len = 40 + ((i * 11 + layer * 7) % 140);
        const x = ((i * 53 + frame * speed) % (PIXEL_W + 160)) - 80;
        const alphaCore = 0.04 + ((i * 3 + layer * 5) % 6) * 0.012;
        // Soft falloff: thicker middle, thin ends
        ctx.fillStyle = `rgba(${fr},${fg},${fb},${alphaCore.toFixed(2)})`;
        ctx.fillRect(x, baseY, len, 1);
        ctx.fillStyle = `rgba(${fr},${fg},${fb},${(alphaCore * 0.6).toFixed(2)})`;
        ctx.fillRect(x, baseY + 1, len, 1);
      }
    }
    // Light vignette tying the layers together
    ctx.fillStyle = `rgba(${fr},${fg},${fb},0.08)`;
    ctx.fillRect(0, 70, PIXEL_W, PIXEL_H - 70);
  }
}

export function drawRainPuddles(ctx: CanvasRenderingContext2D, weather: WeatherKind) {
  if (weather !== "rain" && weather !== "storm") return;
  // Puddles on seawall (dark wet patches with lamp reflections).
  const puddles = [60, 200, 360, 480];
  for (const x of puddles) {
    const y = ZONE.seawallTop + ZONE.seawallHeight - 2;
    ctx.fillStyle = "rgba(40,80,120,0.45)";
    ctx.fillRect(x, y, 12, 1);
    ctx.fillRect(x + 1, y - 1, 10, 1);
    ctx.fillStyle = "rgba(255,222,60,0.25)";
    ctx.fillRect(x + 5, y, 2, 1);
  }
}
