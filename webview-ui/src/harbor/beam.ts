import { isDark, type TimeOfDay } from "./daylight";
import { PIXEL_H, PIXEL_W, SKY_TOP, ZONE } from "./palette";
import type { Point } from "./pointer";
import type { ShipHit } from "./vessel";
import type { Area } from "./view";
import type { Word } from "./words";

/** Where the lighthouse has its lamp */
export const LANTERN: Point = { x: 24, y: ZONE.waterTop - 68 };

/** What the beam falls on: a round of light, as wide and as high as this from its middle */
export interface Pool extends Point {
  rx: number;
  ry: number;
  /** How dark all else is */
  shade: number;
}

const POOL = { rx: 50, ry: 42 };
/** The rings of the light, from the edge to the core, and how much each adds */
const RINGS = [[1, 0.5], [0.74, 0.75], [0.46, 1]] as const;

/** A choice puts all else in the shade. By day the light would hardly show, so whoever needs somebody does half of that. */
const SHADES = { chosen: 0.34, called: 0.16 };

/** How long the light stays on each of several ports that need somebody: six seconds */
const TURN = 180;

/** How soon each of them has its turn. A port that is late comes last, because somebody has started its server already. */
const TURNS: Partial<Record<Word, number>> = { taken: 0, missing: 1, failed: 1, late: 2 };

/** On which of them the light is, or was before that one stopped calling, and since which frame */
let turn: { hit: ShipHit; since: number } | undefined;

/** Where the light has got to, and in which frame. It swings from one berth to the next. */
let aim: Pool | undefined;
let aimedIn = 0;

/** What is left of its way after one frame. In a second and a quarter the light is there. */
const LEFT = 0.88;

/** The part of the scene that is lit when the selected vessel does not drift. */
export function litBerth(selectedKey: string | null, hits: ShipHit[]): Area | undefined {
  const home = hits.find((h) => h.key === selectedKey)?.home;
  return home && { x: home.x - 60, y: home.y - 60, w: 120, h: 120 };
}

const turnOf = ({ word }: ShipHit) => (word && TURNS[word]) ?? Infinity;

/** The order in which the light comes to them: the lower port first, wherever nothing else decides */
const inTurn = (a: ShipHit, b: ShipHit) => turnOf(a) - turnOf(b) || a.port - b.port || (a.key < b.key ? -1 : 1);

/** Whom the light is on now. Whoever has it keeps it for the whole of a turn, also while others come and go. */
function called(hits: ShipHit[], frame: number, still: boolean) {
  const calls = hits.filter((hit) => turnOf(hit) < Infinity).sort(inTurn);
  const last = still ? undefined : turn;
  const now = calls.find(({ key }) => key === last?.hit.key);
  // A harbour that is opened again counts from 0.
  if (last && now && frame >= last.since && frame < last.since + TURN) return now;
  // It goes on from there even if that one calls no longer, or whoever comes last would wait for ever.
  const next = (last && calls.find((hit) => inTurn(last.hit, hit) < 0)) ?? calls[0];
  turn = next && { hit: next, since: frame };
  return next;
}

/** Turns the lamp on what is chosen, else on all that need somebody, one after the other. When nobody does, it sweeps the water at night. */
export function turnBeam(hits: ShipHit[], selectedKey: string | null, frame: number, still: boolean, tod: TimeOfDay, isShaded: boolean): Pool | undefined {
  const chosen = hits.find(({ key }) => key === selectedKey);
  const hit = chosen ?? called(hits, frame, still);
  if (!hit && !isDark(tod)) return (aim = undefined);
  const goal = hit
    ? { x: hit.x + hit.w / 2, y: hit.home.y - 3, ...POOL, shade: chosen ? (isShaded ? SHADES.chosen : 0) : isDark(tod) ? 0 : SHADES.called }
    : { x: PIXEL_W * (0.55 + 0.38 * Math.sin((still ? 0 : frame) * 0.006)), y: ZONE.waterTop + 58, rx: 60, ry: 18, shade: 0 };
  // While nobody attends to the harbour only some of the frames are drawn, and the light swings as fast as ever.
  const share = 1 - LEFT ** Math.max(0, frame - aimedIn);
  aimedIn = frame;
  if (!aim || still) aim = goal;
  else for (const part of ["x", "y", "rx", "ry", "shade"] as const) aim[part] += (goal[part] - aim[part]) * share;
  return aim;
}

/** The stretch of each row that the light reaches: the round that it ends in, and the wedge from the lamp that touches it on both sides */
function rowsOf({ x, y, rx, ry }: Pool, ring: number): [y: number, from: number, to: number][] {
  const [a, b] = [rx * ring, ry * ring];
  // Where a line from the lamp touches the round is easy to say as long as it is a circle, so it is made one.
  const [u, v] = [(LANTERN.x - x) / a, (LANTERN.y - y) / b];
  const [toLamp, apart] = [Math.atan2(v, u), Math.acos(1 / Math.max(1, Math.hypot(u, v)))];
  const corners = [LANTERN, ...[toLamp - apart, toLamp + apart].map((angle) => ({ x: x + a * Math.cos(angle), y: y + b * Math.sin(angle) }))];
  const rows: [number, number, number][] = [];
  const [top, bottom] = [Math.min(...corners.map((c) => c.y), y - b), Math.max(...corners.map((c) => c.y), y + b)];
  for (let row = Math.max(SKY_TOP, Math.floor(top)); row <= Math.min(PIXEL_H - 1, bottom); row++) {
    const at: number[] = [];
    for (const [i, from] of corners.entries()) {
      const to = corners[(i + 1) % 3];
      if ((from.y <= row) !== (to.y <= row)) at.push(from.x + (row - from.y) / (to.y - from.y) * (to.x - from.x));
    }
    const wide = Math.sqrt(Math.max(0, 1 - ((row - y) / b) ** 2)) * a;
    if (wide) at.push(x - wide, x + wide);
    if (at.length) rows.push([row, Math.round(Math.min(...at)), Math.round(Math.max(...at))]);
  }
  return rows;
}

/** Lays the light over the town and the water. Its edges are steps, like everything else. By day it takes more of it, the less all else is in the shade. */
export function drawBeam(ctx: CanvasRenderingContext2D, pool: Pool, tod: TimeOfDay) {
  const [strength, edge, core] = isDark(tod) ? [0.3, "255,176,72", "255,206,120"] : [0.34 - pool.shade * 0.47, "255,226,150", "255,240,190"];
  for (const [ring, part] of RINGS) {
    ctx.fillStyle = `rgba(${ring > 0.5 ? edge : core},${(strength * part).toFixed(3)})`;
    for (const [y, from, to] of rowsOf(pool, ring)) ctx.fillRect(from, y, to - from, 1);
  }
}

export const shadeColor = (strength: number) => `rgba(5,9,22,${strength.toFixed(3)})`;

/** Darkens everything that the light does not reach. */
export function drawShade(ctx: CanvasRenderingContext2D, pool: Pool) {
  ctx.fillStyle = shadeColor(pool.shade);
  const rows = new Map(rowsOf(pool, 1).map(([y, from, to]) => [y, [from, to]]));
  for (let y = SKY_TOP; y < PIXEL_H; y++) {
    const [from, to] = rows.get(y) ?? [PIXEL_W, PIXEL_W];
    ctx.fillRect(0, y, from, 1);
    ctx.fillRect(to, y, PIXEL_W - to, 1);
  }
}
