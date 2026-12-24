import { type Conn } from "../types";
import { strHash } from "./hash";
import { PIXEL_W, THEMES, ZONE } from "./palette";

type RoofKind = "flat" | "peaked" | "hipped";

export interface Building {
  x: number;
  width: number;
  height: number;
  topY: number;
  baseY: number;
  wallColor: string;
  roofColor: string;
  windowCols: number;
  windowRows: number;
  hasShutters: boolean;
  hasLaundry: boolean;
  hasFlowers: boolean;
  hasBalcony: boolean;
  hasArchedWindow: boolean;
  roof: RoofKind;
  process: string;
  port: number;
  ports: Conn[];
  isCathedralAnchor?: boolean;
  back?: boolean;
}

/** Where the bell tower stands on the roof of the cathedral. */
export function bellTower(cathedral: Building) {
  const height = 40;
  return {
    x: cathedral.x + Math.floor(cathedral.width / 2) - 6,
    top: cathedral.topY - 4 - height,
    height
  };
}

export function buildSkyline(
  listen: Conn[],
  theme: import("../types").ThemeKind
): Building[] {
  const groups = new Map<string, Conn[]>();
  for (const c of listen) {
    const k = c.process || "?";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(c);
  }
  let entries = Array.from(groups.entries())
    .map(([process, ports]) => ({ process, ports }))
    .sort((a, b) => b.ports.length - a.ports.length);

  const maxBuildings = 18;
  if (entries.length > maxBuildings) entries = entries.slice(0, maxBuildings);

  const startX = 0;
  const endX = PIXEL_W - 96;
  const baseY = ZONE.seawallTop - 1;
  const palette = THEMES[theme];

  const out: Building[] = [];
  const anchorProcess = entries[0]?.process;

  // First pass: foreground row with varied widths, guaranteed to fill startX→endX.
  // Compute raw widths first, then scale so sum equals endX-startX.
  const rawW: number[] = [];
  for (const e of entries) {
    const hash = strHash(e.process);
    const portWeight = Math.log2(e.ports.length + 1);
    const w = 32 + portWeight * 8 + (hash % 18);
    rawW.push(Math.min(82, Math.max(24, Math.floor(w))));
  }
  const totalRaw = rawW.reduce((a, b) => a + b, 0) || 1;
  const target = endX - startX;
  const scale = target / totalRaw;
  let cursor = startX;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const hash = strHash(e.process);
    const portWeight = Math.log2(e.ports.length + 1);
    const width = Math.max(22, Math.round(rawW[i] * scale));
    const stories = Math.min(7, Math.max(3, Math.floor(portWeight) + 2 + ((hash >> 1) % 2)));
    const storyH = 13;
    const totalH = stories * storyH + 6;
    const wall = palette.wallPalette[hash % palette.wallPalette.length];
    const roofKind: RoofKind = pickRoof(hash);
    const x = cursor;
    const topY = baseY - totalH;
    const isCathedral = e.process === anchorProcess && e.ports.length >= 2;
    out.push({
      x,
      width: width + 1, // +1 overlap to prevent hairline gap
      height: totalH,
      topY,
      baseY,
      wallColor: wall,
      roofColor: ((hash >> 2) % 3) === 0 ? palette.roofDark : palette.roof,
      windowCols: width < 36 ? 2 : width < 56 ? 3 : 4,
      windowRows: stories,
      hasShutters: (hash >> 3) % 2 === 0,
      hasLaundry: (hash >> 4) % 3 === 0,
      hasFlowers: (hash >> 5) % 3 === 0,
      hasBalcony: (hash >> 6) % 4 === 0,
      hasArchedWindow: (hash >> 7) % 3 === 0,
      roof: roofKind,
      process: e.process,
      port: e.ports[0]?.port ?? 0,
      ports: e.ports,
      isCathedralAnchor: isCathedral
    });
    cursor += width;
  }

  // Second pass: back row of dimmer simpler buildings for depth.
  const backRow: Building[] = [];
  const backCount = Math.min(12, Math.max(3, Math.floor(out.length / 2)));
  for (let i = 0; i < backCount; i++) {
    const sample = out[(i * 3) % Math.max(out.length, 1)];
    if (!sample) break;
    const hash = strHash(`back:${sample.process}:${i}`);
    const width = 26 + (hash % 24);
    const stories = 3 + (hash % 3);
    const totalH = stories * 12 + 4;
    const wall = palette.wallPalette[(hash + 3) % palette.wallPalette.length];
    const x = (i * (PIXEL_W - 100) / backCount) + ((hash % 8) - 4);
    backRow.push({
      x,
      width,
      height: totalH,
      topY: baseY - totalH + 8, // peek above foreground
      baseY: baseY - 4,
      wallColor: wall,
      roofColor: palette.roofDark,
      windowCols: 2,
      windowRows: stories,
      hasShutters: false,
      hasLaundry: false,
      hasFlowers: false,
      hasBalcony: false,
      hasArchedWindow: false,
      roof: pickRoof(hash),
      process: `__back_${i}`,
      port: 0,
      ports: [],
      back: true
    });
  }

  return [...backRow, ...out];
}

function pickRoof(hash: number): RoofKind {
  const r = hash % 9;
  if (r < 4) return "peaked";
  if (r < 7) return "flat";
  return "hipped";
}
