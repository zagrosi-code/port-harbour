import { mixColor } from "./colors";
import { PIXEL_W } from "./palette";

export type TimeOfDay = "dawn" | "day" | "goldenHour" | "dusk" | "night";

export function getTimeOfDay(): TimeOfDay {
  const h = new Date().getHours();
  if (h >= 5 && h < 7) return "dawn";
  if (h >= 7 && h < 17) return "day";
  if (h >= 17 && h < 19) return "goldenHour";
  if (h >= 19 && h < 21) return "dusk";
  return "night";
}

/** Goes over into the next part of the day in the hour before it, or all at once in a harbour that stands still. */
export function getSmoothSky(still = false): SkyPalette {
  const d = new Date();
  const h = d.getHours();
  const m = d.getMinutes();
  const tod = getTimeOfDay();
  // Determine fractional progress to next TOD (last hour of each window = blend phase)
  const boundaryHour =
    tod === "dawn" ? 7 :
    tod === "day" ? 17 :
    tod === "goldenHour" ? 19 :
    tod === "dusk" ? 21 :
    5; // night → dawn
  const hoursTo = boundaryHour > h ? boundaryHour - h : 24 - h + boundaryHour;
  // Only blend in the last hour before transition
  if (still || hoursTo > 1) return skyForTime(tod);
  const next: TimeOfDay =
    tod === "dawn" ? "day" :
    tod === "day" ? "goldenHour" :
    tod === "goldenHour" ? "dusk" :
    tod === "dusk" ? "night" :
    "dawn";
  const frac = (60 - m) / 60; // 1 at start of last hour, 0 at end
  const t = 1 - frac; // 0..1 toward next
  const a = skyForTime(tod);
  const b = skyForTime(next);
  return blendSky(a, b, t);
}

function blendSky(a: SkyPalette, b: SkyPalette, t: number): SkyPalette {
  return {
    skyHigh: mixColor(a.skyHigh, b.skyHigh, t),
    skyLow: mixColor(a.skyLow, b.skyLow, t),
    hillFar: mixColor(a.hillFar, b.hillFar, t),
    hillMid: mixColor(a.hillMid, b.hillMid, t),
    cloudTint: a.cloudTint * (1 - t) + b.cloudTint * t,
    sunX: a.sunX * (1 - t) + b.sunX * t,
    sunY: a.sunY * (1 - t) + b.sunY * t,
    sunColor: mixColor(a.sunColor, b.sunColor, t),
    sunGlow: mixColor(a.sunGlow, b.sunGlow, t),
    waterShallow: mixColor(a.waterShallow, b.waterShallow, t),
    waterMid: mixColor(a.waterMid, b.waterMid, t),
    waterDeep: mixColor(a.waterDeep, b.waterDeep, t),
    starsAlpha: a.starsAlpha * (1 - t) + b.starsAlpha * t,
    windowGlowChance: a.windowGlowChance * (1 - t) + b.windowGlowChance * t,
    ambient: a.ambient * (1 - t) + b.ambient * t
  };
}

export interface SkyPalette {
  skyHigh: string;
  skyLow: string;
  hillFar: string;
  hillMid: string;
  cloudTint: number;
  sunX: number;
  sunY: number;
  sunColor: string;
  sunGlow: string;
  waterShallow: string;
  waterMid: string;
  waterDeep: string;
  starsAlpha: number;
  windowGlowChance: number;
  ambient: number; // 1 = full sun, 0.3 = dim
}

function skyForTime(t: TimeOfDay): SkyPalette {
  switch (t) {
    case "dawn":
      return {
        skyHigh: "#5a4a8a", skyLow: "#ffb6a3",
        hillFar: "#7a8a8c", hillMid: "#5a6a64",
        cloudTint: 0.3,
        sunX: PIXEL_W - 70, sunY: 95,
        sunColor: "#ffd8a8", sunGlow: "#ff9a7a",
        waterShallow: "#5b8caf", waterMid: "#3a6088", waterDeep: "#1a3a5c",
        starsAlpha: 0.15, windowGlowChance: 0.5, ambient: 0.75
      };
    case "day":
      return {
        skyHigh: "#9bd9ff", skyLow: "#cdeaff",
        hillFar: "#7a9a8c", hillMid: "#4f7064",
        cloudTint: 0,
        sunX: PIXEL_W - 70, sunY: 56,
        sunColor: "#ffe9a8", sunGlow: "#ffd884",
        waterShallow: "#5b9caf", waterMid: "#3a7088", waterDeep: "#214a5c",
        starsAlpha: 0, windowGlowChance: 0.2, ambient: 1.0
      };
    case "goldenHour":
      return {
        skyHigh: "#5a3a78", skyLow: "#ffa66b",
        hillFar: "#6a7a7a", hillMid: "#4a5a54",
        cloudTint: 0.4,
        sunX: PIXEL_W - 80, sunY: 130,
        sunColor: "#ffcd5a", sunGlow: "#ff7a3a",
        waterShallow: "#a07a8c", waterMid: "#5a4a78", waterDeep: "#2a2a4c",
        starsAlpha: 0.05, windowGlowChance: 0.55, ambient: 0.85
      };
    case "dusk":
      return {
        skyHigh: "#2a1a4c", skyLow: "#7a4a8a",
        hillFar: "#3a4a4c", hillMid: "#1f3034",
        cloudTint: 0.55,
        sunX: PIXEL_W - 60, sunY: 160,
        sunColor: "#ff6a3a", sunGlow: "#aa3a4a",
        waterShallow: "#3a4a6c", waterMid: "#2a3a5c", waterDeep: "#0a1a3c",
        starsAlpha: 0.5, windowGlowChance: 0.8, ambient: 0.55
      };
    case "night":
      return {
        skyHigh: "#0a0a2a", skyLow: "#1a2a5c",
        hillFar: "#1a2a34", hillMid: "#0f1a24",
        cloudTint: 0.7,
        sunX: PIXEL_W - 100, sunY: 60,
        sunColor: "#dcdcff", sunGlow: "#8a8aff",
        waterShallow: "#1a2a4c", waterMid: "#0a1a3c", waterDeep: "#02061a",
        starsAlpha: 0.95, windowGlowChance: 0.95, ambient: 0.35
      };
  }
}
