import type { ThemeKind } from "../types";

/** How wide the harbour is, and where its water ends. It is built to the size of its window, and nothing of it lies outside. */
export let PIXEL_W = 640;
export let PIXEL_H = 360;
/** The first row in view. A tall window shows more sky above the scene, and a low one less of it. */
export let SKY_TOP = 0;

/** The narrowest harbour, which fits into the narrowest side bar of VS Code, and the widest one. */
export const NARROWEST = 170;
export const WIDEST = 1280;
/** Where the last house ends, before the palazzo */
export const townEnd = () => PIXEL_W - 96;
/** The height that the scene was drawn for. */
export const FULL_H = 360;

/** Lays the harbour out for a window of so many columns and rows. Of the height that a tall one has to spare, more goes to the vessels than to the sky. */
export function setHarbourSize(columns: number, rows: number) {
  const spare = rows - FULL_H;
  const deeper = Math.max(0, Math.floor(spare * 0.6));
  PIXEL_W = Math.min(WIDEST, Math.max(NARROWEST, columns));
  PIXEL_H = FULL_H + deeper;
  SKY_TOP = deeper - spare;
}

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
  lampGlow: "#ffe9a8",
  neon: ["#ff3fa8", "#2fe3ee", "#ffd23c", "#52f06a"],
  windowShutter: "#3e6276",
  windowShutterRed: "#9a443a",
  doorDark: "#3a2516",
  flower: "#e25c66",
  flowerLeaf: "#5fa371",
  laundry: ["#ffb6c1", "#86c7ff", "#f3d489", "#c3f0a8", "#ff9ec1"],
  // Tower / cathedral
  towerWall: "#f3ecd4",
  towerRoof: "#3c5c4f",
  // Palazzo (docker bay)
  palazzoWall: "#b34a3c",
  palazzoTrim: "#7d2f24",
  palazzoBalc: "#3a1a14",
  palazzoRoof: "#5a2418",
  // Seawall
  seawallStone: "#8d8371",
  seawallTop: "#b9ad93",
  seawallShadow: "#4b4a40",
  seawallMortar: "#70685a",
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
      "#a7adbd", "#b9aebb", "#94a3b4", "#c4bdc0", "#a3b1b6",
      "#b0a6bf", "#8f9db0", "#cdc5bd", "#9fabbe", "#b5bcc2", "#8b95aa"
    ],
    roof: "#4a5472", roofDark: "#363e5a", roofTrim: "#262c44"
  },
  caribbean: {
    wallPalette: [
      "#ffda8c", "#ff8c28", "#5fa371", "#f27ba0", "#ffde3c",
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
