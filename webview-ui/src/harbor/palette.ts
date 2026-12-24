import type { ThemeKind } from "../types";

export const PIXEL_W = 640;
export const PIXEL_H = 360;

export const ZONE = {
  skyHeight: 140,
  seawallTop: 230,
  seawallHeight: 16,
  waterTop: 246
};

export const PALETTE = {
  // Facades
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
  workerYellow: "#e8c25a"
};

export const THEMES: Record<ThemeKind, { wallPalette: string[]; roof: string; roofDark: string; roofTrim: string }> = {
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
