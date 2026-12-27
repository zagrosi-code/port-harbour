import type { ExpectedPort } from "../../../src/expected";
import { berthKey, type Conn, connKey } from "../types";
import { type Berth, vesselOf } from "./berths";
import { emptyBerth } from "./boards";
import { drawBerths } from "./boats";
import { skyForTime } from "./daylight";
import { berthOf } from "./mooring";
import type { TooltipColors } from "./tooltips";
import { LARGE } from "./vessel";

/** Who has a portrait: a listener, or the empty berth of a port that nobody listens at */
export interface Sitter {
  port: number;
  /** What the projects expect at the port */
  expected?: readonly ExpectedPort[];
  conn?: Conn;
  /** Whether Docker names a container for it */
  isPublished?: boolean;
}

/** How much of the harbour a portrait shows, in pixels of the scene */
export const PORTRAIT = { w: 88, h: 64 };
/** The row of the deck, and how much free water a board has on both sides */
const [DECK, ROOM] = [40, 20];

const { skyLow, waterShallow, waterMid } = skyForTime("night");
/** What lies behind it, and from which row on */
export const NIGHT = [[0, skyLow], [30, waterShallow], [46, waterMid]] as const;

/** Moors it in the middle, or at another place, where nothing moves it. It has the flag and the freight that it has in the harbour. */
export function pose({ port, expected = [], conn, isPublished }: Sitter, { middle = PORTRAIT.w / 2, deck = DECK } = {}): Berth {
  const key = conn ? connKey(conn) : berthKey(port);
  const own = berthOf(key);
  const moored = { berth: own?.berth ?? 1, size: LARGE, tick: 0, selected: false, packed: false, cramped: false, tight: false };
  const hit = { key, port, expected, home: { x: middle, y: deck } };
  if (!conn) return emptyBerth({ ...moored, width: LARGE.boat }, hit, deck, ROOM);
  const { word, ...vessel } = vesselOf(conn, expected, isPublished, own?.load);
  const width = vessel.kind === "forward" ? LARGE.yacht : LARGE.boat;
  const x = hit.home.x - width / 2;
  return {
    ...moored, ...vessel, width, x, y: deck, mirrored: false,
    hit: { ...hit, conn, word, x, y: deck - LARGE.mast, w: width, h: LARGE.mast + LARGE.hull, deck, history: 0 }
  };
}

/** Draws it as it lies in the harbour at night, when its lamp says the most. */
export function drawPortrait(ctx: CanvasRenderingContext2D, sitter: Sitter, colors?: TooltipColors) {
  for (const [y, color] of NIGHT) {
    ctx.fillStyle = color;
    ctx.fillRect(0, y, PORTRAIT.w, PORTRAIT.h - y);
  }
  drawBerths(ctx, [pose(sitter)], { night: true, still: true, colors });
}
