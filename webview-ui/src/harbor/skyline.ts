import { groupRows } from "../../../src/listeners";
import type { Conn, ThemeKind } from "../types";
import { strHash } from "./hash";
import { PIXEL_W, THEMES, townEnd, ZONE } from "./palette";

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
  roof: RoofKind;
  process: string;
  ports: Conn[];
  isCathedralAnchor?: boolean;
  back?: boolean;
}

/** What the building of a process is called among all that answers. */
export function buildingKey({ process }: Building) {
  return `bldg:${process}`;
}

export const TOWER_W = 12;
/** Left of this column stands the lighthouse. */
const LIGHTHOUSE_END = 36;

/** Where the bell tower stands on the roof of the cathedral: in its middle, unless the lighthouse would stand before it. */
export function bellTower(cathedral: Building) {
  const height = 40;
  const middle = cathedral.x + Math.floor((cathedral.width - TOWER_W) / 2);
  return {
    x: Math.max(middle, Math.min(LIGHTHOUSE_END, cathedral.x + cathedral.width - TOWER_W)),
    top: cathedral.topY - 4 - height,
    height
  };
}

/** Parts the fourth house from the fifth where six or more leave room for it, and has a bridge across it. */
const ALLEY_W = 14;

/** No house gets wider. Where those of a few programs end, the distant town stands behind the quay. */
const HOUSE_W = 150;
/** Nor does any get narrower. Whoever has no room before the palazzo, or comes after the eighteenth, has no house. */
const NARROWEST_HOUSE_W = 22;
const MOST_HOUSES = 18;
/** The cathedral reaches past the lighthouse, which would hide its tower and the princess in it. */
const CATHEDRAL_W = LIGHTHOUSE_END + TOWER_W;

/** Divides this width in the ratio of these shares, but gives each its least. What that takes from the others they give in the same ratio. */
function shareOut(width: number, shares: number[], least: (i: number) => number): number[] {
  const given = new Map<number, number>();
  for (;;) {
    const open = shares.flatMap((share, i) => given.has(i) ? [] : [{ i, share }]);
    const scale = (width - [...given.values()].reduce((a, b) => a + b, 0)) / open.reduce((sum, { share }) => sum + share, 0);
    const short = open.filter(({ i, share }) => share * scale < least(i));
    for (const { i } of short) given.set(i, least(i));
    if (!short.length) return shares.map((share, i) => given.get(i) ?? share * scale);
  }
}

/** Whose house a listener belongs to */
export const ownerOf = ({ process }: Conn) => process || "?";

export function buildSkyline(listen: Conn[], theme: ThemeKind): Building[] {
  const startX = 0;
  const endX = townEnd();
  const programs = [...groupRows(listen, ownerOf)]
    .map(([process, ports]) => ({ process, ports }))
    .sort((a, b) => b.ports.length - a.ports.length);
  const hasCathedral = programs[0]?.ports.length >= 2;
  const least = (i: number) => hasCathedral && i === 0 ? CATHEDRAL_W : NARROWEST_HOUSE_W;
  const entries = programs.slice(0, Math.min(MOST_HOUSES, 1 + Math.floor((endX - startX - least(0)) / NARROWEST_HOUSE_W)));
  const baseY = ZONE.seawallTop - 1;
  const palette = THEMES[theme];

  const out: Building[] = [];

  // First pass: foreground row with varied widths, which fills startX→endX if there are enough houses.
  // Compute raw widths first, then scale so sum equals endX-startX, less the alley.
  const rawW: number[] = [];
  for (const e of entries) {
    const hash = strHash(e.process);
    const portWeight = Math.log2(e.ports.length + 1);
    const w = 32 + portWeight * 8 + (hash % 18);
    rawW.push(Math.min(82, Math.max(24, Math.floor(w))));
  }
  const totalRaw = rawW.reduce((a, b) => a + b, 0);
  const target = endX - startX;
  const alley = entries.length >= 6 && totalRaw + ALLEY_W <= target ? ALLEY_W : 0;
  const widths = shareOut(target - alley, rawW, least);
  let cursor = startX;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const hash = strHash(e.process);
    const portWeight = Math.log2(e.ports.length + 1);
    const width = Math.min(HOUSE_W, Math.round(widths[i]));
    const stories = Math.min(7, Math.max(3, Math.floor(portWeight) + 2 + ((hash >> 1) % 2)));
    const storyH = 13;
    const totalH = stories * storyH + 6;
    const wall = palette.wallPalette[hash % palette.wallPalette.length];
    const roofKind: RoofKind = pickRoof(hash);
    const x = cursor;
    const topY = baseY - totalH;
    out.push({
      x,
      width: width + 1, // +1 overlap to prevent hairline gap
      height: totalH,
      topY,
      baseY,
      wallColor: wall,
      roofColor: ((hash >> 2) % 3) === 0 ? palette.roofDark : palette.roof,
      windowCols: Math.max(2, Math.round(width / 16)),
      windowRows: stories,
      hasShutters: (hash >> 3) % 2 === 0,
      hasLaundry: (hash >> 4) % 3 === 0,
      hasFlowers: (hash >> 5) % 3 === 0,
      hasBalcony: (hash >> 6) % 4 === 0,
      roof: roofKind,
      process: e.process,
      ports: e.ports,
      isCathedralAnchor: hasCathedral && i === 0
    });
    cursor += width + (i === 3 ? alley : 0);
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
    const x = Math.round(i * (PIXEL_W - 100) / backCount) + (hash % 8) - 4;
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
      roof: pickRoof(hash),
      process: `__back_${i}`,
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
