export const PIXEL_W = 640;

export const PIXEL_H = 360;

export type TimeOfDay = "dawn" | "day" | "goldenHour" | "dusk" | "night";

export function getTimeOfDay(): TimeOfDay {
  const h = new Date().getHours();
  if (h >= 5 && h < 7) return "dawn";
  if (h >= 7 && h < 17) return "day";
  if (h >= 17 && h < 19) return "goldenHour";
  if (h >= 19 && h < 21) return "dusk";
  return "night";
}

// Smooth palette interpolation between current and next TOD.
export function getSmoothSky(): SkyPalette {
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
  if (hoursTo > 1) return skyForTime(tod);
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

export const ZONE = {
  skyTop: 0,
  skyHeight: 140,
  hillTop: 70,
  buildingsTop: 90,
  seawallTop: 230,
  seawallHeight: 16,
  waterTop: 246,
  waterHeight: 114
};

export const PALETTE = {
  // Sky
  skyHigh: "#9bd9ff",
  skyLow: "#cdeaff",
  cloud: "#ffffff",
  sun: "#ffe9a8",
  // Hills behind buildings
  hillFar: "#7a9a8c",
  hillMid: "#4f7064",
  window: "#314a5e",
  windowGlow: "#ffd884",
  windowShutter: "#3e6276",
  windowShutterRed: "#9a443a",
  doorDark: "#3a2516",
  flower: "#e25c66",
  flowerLeaf: "#5fa371",
  laundry: ["#ffb6c1", "#86c7ff", "#ffd884", "#c3f0a8", "#ff9ec1"],
  // Tower / cathedral
  towerWall: "#f3ecd4",
  towerRoof: "#3c5c4f",
  // Palazzo (docker bay)
  palazzoWall: "#b34a3c",
  palazzoTrim: "#7d2f24",
  palazzoBalc: "#3a1a14",
  palazzoRoof: "#5a2418",
  // Seawall
  seawallStone: "#2c3434",
  seawallTop: "#444c4c",
  seawallShadow: "#1a1f1f",
  seawallMortar: "#4a544c",
  // Water
  waterDeep: "#214a5c",
  waterMid: "#3a7088",
  waterShallow: "#5b9caf",
  waterReflect: "#7ec5d8",
  // Boats
  hullBlue: "#2e4a6b",
  hullRed: "#a64a36",
  hullGreen: "#4a7048",
  hullCabin: "#cfd4d4",
  hullDeck: "#3a2c1c",
  ropeColor: "#241a10",
  mast: "#241a10",
  smoke: "#d3d3d3",
  workerSkin: "#e2b692",
  workerShirt: "#3a5a78",
  workerRed: "#a64a36",
  workerYellow: "#e8c25a",
  bubbleBg: "#fffbe6",
  bubbleBorder: "#241a10",
  bubbleText: "#241a10"
};

// Bitmap pixel font (3 wide × 5 tall). Each char = 5 row-bit-patterns.
// MSB-first within 3 bits. Renders crisp at any scale.
const FONT5: Record<string, number[]> = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  J: [0b001, 0b001, 0b001, 0b101, 0b010],
  K: [0b101, 0b110, 0b100, 0b110, 0b101],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b111, 0b101, 0b101],
  N: [0b101, 0b111, 0b111, 0b111, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  P: [0b110, 0b101, 0b110, 0b100, 0b100],
  Q: [0b010, 0b101, 0b101, 0b011, 0b001],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b011, 0b100, 0b010, 0b001, 0b110],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b011],
  V: [0b101, 0b101, 0b101, 0b010, 0b010],
  W: [0b101, 0b101, 0b111, 0b111, 0b101],
  X: [0b101, 0b101, 0b010, 0b101, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
  Z: [0b111, 0b001, 0b010, 0b100, 0b111],
  "0": [0b010, 0b101, 0b101, 0b101, 0b010],
  "1": [0b010, 0b110, 0b010, 0b010, 0b111],
  "2": [0b110, 0b001, 0b010, 0b100, 0b111],
  "3": [0b110, 0b001, 0b010, 0b001, 0b110],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
  "5": [0b111, 0b100, 0b110, 0b001, 0b110],
  "6": [0b011, 0b100, 0b110, 0b101, 0b010],
  "7": [0b111, 0b001, 0b010, 0b100, 0b100],
  "8": [0b010, 0b101, 0b010, 0b101, 0b010],
  "9": [0b010, 0b101, 0b011, 0b001, 0b110],
  " ": [0, 0, 0, 0, 0],
  "/": [0b001, 0b001, 0b010, 0b100, 0b100],
  "-": [0b000, 0b000, 0b111, 0b000, 0b000],
  ".": [0b000, 0b000, 0b000, 0b000, 0b010],
  ":": [0b000, 0b010, 0b000, 0b010, 0b000]
};

export const FONT_W = 3;

const FONT_H = 5;

export const FONT_GAP = 1;

export function pixelTextWidth(text: string): number {
  return text.length * (FONT_W + FONT_GAP) - FONT_GAP;
}

export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string
) {
  ctx.fillStyle = color;
  const upper = text.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    const glyph = FONT5[ch];
    const cx = x + i * (FONT_W + FONT_GAP);
    if (!glyph) continue;
    for (let r = 0; r < FONT_H; r++) {
      const row = glyph[r];
      if (!row) continue;
      for (let c = 0; c < FONT_W; c++) {
        if (row & (1 << (FONT_W - 1 - c))) {
          ctx.fillRect(cx + c, y + r, 1, 1);
        }
      }
    }
  }
}

export const THEMES: Record<import("../types").ThemeKind, { wallPalette: string[]; roof: string; roofDark: string; roofTrim: string }> = {
  mediterranean: {
    wallPalette: [
      "#ead2b3", "#e2a8aa", "#c9d4cc", "#9fc2bc", "#d8a888",
      "#bfa6d4", "#dccfa5", "#aebccd", "#c97a72", "#e5b8c4", "#9ab2a3"
    ],
    roof: "#a64a36", roofDark: "#7d3527", roofTrim: "#5a2418"
  },
  tokyo: {
    wallPalette: [
      "#1a2a4c", "#2a1a4c", "#3a3a5c", "#1a1a3c", "#3a2a5c",
      "#4a3a6c", "#2a3a5c", "#5a4a8c", "#3a4a6c", "#1a2a3c", "#0a0a2c"
    ],
    roof: "#ff00aa", roofDark: "#a4257a", roofTrim: "#5a0e4c"
  },
  caribbean: {
    wallPalette: [
      "#ffd884", "#ff8c28", "#5fa371", "#ff4a8d", "#ffde3c",
      "#3acdb5", "#ff7a3a", "#9ab2a3", "#e25c66", "#86c7ff", "#bff0ff"
    ],
    roof: "#e25c66", roofDark: "#a4253a", roofTrim: "#5a141a"
  },
  scandinavian: {
    wallPalette: [
      "#e0d8c4", "#c9d4cc", "#cdcacd", "#a8b2c0", "#dccdc0",
      "#8a9aa8", "#cdc4b8", "#aebccd", "#b8a098", "#d4c8b8", "#a8b8c4"
    ],
    roof: "#3a3a3a", roofDark: "#1a1a1a", roofTrim: "#0a0a0a"
  }
};

export function strHash(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function darken(hex: string, amt: number): string {
  return mixColor(hex, "#000000", amt);
}

export function lighten(hex: string, amt: number): string {
  return mixColor(hex, "#ffffff", amt);
}

export function desat(hex: string, amt: number): string {
  const [r, g, b] = parseHex(hex);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const nr = Math.round(r * (1 - amt) + lum * amt);
  const ng = Math.round(g * (1 - amt) + lum * amt);
  const nb = Math.round(b * (1 - amt) + lum * amt);
  return mixColor(`rgb(${nr},${ng},${nb})`, "#cdeaff", amt * 0.45);
}

export function mixColor(a: string, b: string, t: number): string {
  const pa = parseColor(a);
  const pb = parseColor(b);
  const r = Math.round(pa[0] * (1 - t) + pb[0] * t);
  const g = Math.round(pa[1] * (1 - t) + pb[1] * t);
  const bl = Math.round(pa[2] * (1 - t) + pb[2] * t);
  return `rgb(${r},${g},${bl})`;
}

export function parseColor(c: string): [number, number, number] {
  if (c.startsWith("#")) return parseHex(c);
  const m = c.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [0, 0, 0];
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16)
  ];
}
