import type { WeatherKind } from "../types";
import { mixColor } from "./colors";
import { PIXEL_W } from "./palette";

export type TimeOfDay = "dawn" | "day" | "goldenHour" | "dusk" | "night";

/** Whether lamps are lit */
export const isDark = (tod: TimeOfDay) => tod === "dusk" || tod === "night" || tod === "dawn";

export function getTimeOfDay(): TimeOfDay {
  const h = new Date().getHours();
  if (h >= 5 && h < 7) return "dawn";
  if (h >= 7 && h < 17) return "day";
  if (h >= 17 && h < 19) return "goldenHour";
  if (h >= 19 && h < 21) return "dusk";
  return "night";
}

/** Goes over into the next part of the day in the hour before it, or all at once in a harbour that stands still. */
export function getSmoothSky(still = false, weather: WeatherKind = "clear"): SkyPalette {
  return inWeather(clearSky(still), weather);
}

function clearSky(still: boolean): SkyPalette {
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
    // On whole pixels, like all that is painted
    sunX: Math.round(a.sunX * (1 - t) + b.sunX * t),
    sunY: Math.round(a.sunY * (1 - t) + b.sunY * t),
    sunColor: mixColor(a.sunColor, b.sunColor, t),
    sunGlow: mixColor(a.sunGlow, b.sunGlow, t),
    waterShallow: mixColor(a.waterShallow, b.waterShallow, t),
    waterMid: mixColor(a.waterMid, b.waterMid, t),
    waterDeep: mixColor(a.waterDeep, b.waterDeep, t),
    starsAlpha: a.starsAlpha * (1 - t) + b.starsAlpha * t,
    windowGlowChance: a.windowGlowChance * (1 - t) + b.windowGlowChance * t,
    ambient: a.ambient * (1 - t) + b.ambient * t,
    light: a.light.map((part, i) => part * (1 - t) + b.light[i] * t) as Light,
    haze: a.haze * (1 - t) + b.haze * t,
    hazeColor: mixColor(a.hazeColor, b.hazeColor, t),
    overcast: a.overcast * (1 - t) + b.overcast * t
  };
}

/** Clouds take the sun, the blue of the sky and the colours of the town. Fog takes what is far away. */
function inWeather(sky: SkyPalette, weather: WeatherKind): SkyPalette {
  if (weather === "clear") return sky;
  const { grey, dark, haze } = {
    rain: { grey: 0.82, dark: 0.12, haze: 0.1 }, storm: { grey: 0.9, dark: 0.34, haze: 0.06 }, fog: { grey: 0.9, dark: 0, haze: 0.42 }
  }[weather];
  // The greys of an hour lie between black and the white of a cloud at noon.
  const cloud = mixColor("#141a2c", weather === "fog" ? "#d5dbd9" : "#9fadb5", sky.ambient);
  const under = (color: string, amount = grey) => mixColor(mixColor(color, cloud, amount), "#0c1220", dark);
  return {
    ...sky,
    skyHigh: under(mixColor(cloud, "#2c3a4c", weather === "fog" ? 0.12 : 0.45)), skyLow: under(sky.skyLow),
    hillFar: under(sky.hillFar, haze + 0.4), hillMid: under(sky.hillMid, haze + 0.2),
    cloudTint: weather === "fog" ? sky.cloudTint : Math.max(sky.cloudTint, 0.35 + dark), sunColor: under(sky.sunColor), sunGlow: under(sky.sunGlow),
    waterShallow: under(sky.waterShallow, 0.55), waterMid: under(sky.waterMid, 0.45), waterDeep: under(sky.waterDeep, 0.3),
    starsAlpha: 0, windowGlowChance: Math.max(sky.windowGlowChance, 0.45), ambient: sky.ambient * (1 - dark),
    light: sky.light.map((part) => part * (0.86 - dark * 0.6)) as Light, haze, hazeColor: cloud, overcast: 1
  };
}

/** How much of the red, the green and the blue of noon is left */
type Light = [red: number, green: number, blue: number];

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
  /** What falls on the town */
  light: Light;
  /** How much of the town is lost in the air, and what colour that has */
  haze: number;
  hazeColor: string;
  /** Whether clouds hide the sun and the moon: 1 is all of them */
  overcast: number;
}

export function skyForTime(t: TimeOfDay): SkyPalette {
  switch (t) {
    case "dawn":
      return {
        skyHigh: "#5a4a8a", skyLow: "#ffb6a3",
        hillFar: "#7a8a8c", hillMid: "#5a6a64",
        cloudTint: 0.3,
        sunX: PIXEL_W - 70, sunY: 95,
        sunColor: "#ffd8a8", sunGlow: "#ff9a7a",
        waterShallow: "#5b8caf", waterMid: "#3a6088", waterDeep: "#1a3a5c",
        starsAlpha: 0.15, windowGlowChance: 0.5, ambient: 0.75,
        light: [0.98, 0.86, 0.86], haze: 0, hazeColor: "#cdeaff", overcast: 0
      };
    case "day":
      return {
        skyHigh: "#9bd9ff", skyLow: "#cdeaff",
        hillFar: "#7a9a8c", hillMid: "#4f7064",
        cloudTint: 0,
        sunX: PIXEL_W - 70, sunY: 56,
        sunColor: "#ffecae", sunGlow: "#ffdb8a",
        waterShallow: "#5b9caf", waterMid: "#3a7088", waterDeep: "#214a5c",
        starsAlpha: 0, windowGlowChance: 0, ambient: 1.0,
        light: [1, 1, 1], haze: 0, hazeColor: "#cdeaff", overcast: 0
      };
    case "goldenHour":
      return {
        skyHigh: "#5a3a78", skyLow: "#ffa66b",
        hillFar: "#6a7a7a", hillMid: "#4a5a54",
        cloudTint: 0.4,
        // Low above the hills, which hide the lower part of it
        sunX: PIXEL_W - 80, sunY: 90,
        sunColor: "#ffcd5a", sunGlow: "#ff7a3a",
        waterShallow: "#a07a8c", waterMid: "#5a4a78", waterDeep: "#2a2a4c",
        starsAlpha: 0.05, windowGlowChance: 0.55, ambient: 0.85,
        light: [1, 0.84, 0.74], haze: 0, hazeColor: "#cdeaff", overcast: 0
      };
    case "dusk":
      return {
        skyHigh: "#2a1a4c", skyLow: "#7a4a8a",
        hillFar: "#3a4a4c", hillMid: "#1f3034",
        cloudTint: 0.55,
        sunX: PIXEL_W - 60, sunY: 160,
        sunColor: "#ff6a3a", sunGlow: "#aa3a4a",
        waterShallow: "#3a4a6c", waterMid: "#2a3a5c", waterDeep: "#0a1a3c",
        starsAlpha: 0.5, windowGlowChance: 0.8, ambient: 0.55,
        light: [0.6, 0.5, 0.72], haze: 0, hazeColor: "#cdeaff", overcast: 0
      };
    case "night":
      return {
        skyHigh: "#0a0a2a", skyLow: "#1a2a5c",
        hillFar: "#1a2a34", hillMid: "#0f1a24",
        cloudTint: 0.7,
        sunX: PIXEL_W - 100, sunY: 60,
        sunColor: "#dcdcff", sunGlow: "#8a8aff",
        waterShallow: "#1a2a4c", waterMid: "#0a1a3c", waterDeep: "#02061a",
        starsAlpha: 0.95, windowGlowChance: 0.95, ambient: 0.35,
        light: [0.3, 0.35, 0.58], haze: 0, hazeColor: "#cdeaff", overcast: 0
      };
  }
}
