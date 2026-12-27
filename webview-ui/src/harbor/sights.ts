import { berthKey } from "../types";
import type { ScenicHit } from "./hits";
import { PIXEL_H, PIXEL_W, SKY_TOP } from "./palette";
import { berthLines } from "./tooltips";
import type { ShipHit } from "./vessel";
import type { Area } from "./view";

/** Something in the picture that the keyboard can reach. */
export interface Sight {
  key: string;
  kind: SightKind;
  /** What its tooltip says. */
  lines: string[];
  /** The same without ages and numbers of clients, which change all the time. */
  gist: string;
  /** Grows with the age that its tooltip tells, until a container is restarted. */
  age: number;
  /** Where it is drawn, as far as that is in the picture. */
  area: Area;
  /** Where up and down lead, from the top of the picture to the bottom. */
  row: number;
  /** The middle of its place in the row. */
  column: number;
  /** Where in its row its turn comes. */
  turn: number;
  /** Where whoever comes next would be the same to a person: at the address of the process, or else at the expected port. */
  addresses: string[];
}

/** Scenery is told apart by how its keys begin. */
const SCENERY = [
  { kind: "Buildings", prefix: "bldg:", row: 0 },
  { kind: "Containers", prefix: "cont:", row: 2001 },
  { kind: "Scenery", prefix: "", row: 2002 }
] as const;

type SightKind = "Vessels" | (typeof SCENERY)[number]["kind"];

/** In the order in which the keyboard goes through them. */
export const SIGHT_KINDS: SightKind[] = ["Vessels", ...SCENERY.map(({ kind }) => kind)];

const UNITS = ["second", "minute", "hour", "day", "week", "month", "year"];

/** As Docker writes it: "2 hours", "About a minute" */
const AGE = new RegExp(`\\b(?:(?:Less than |About )?an?|(\\d+)) (${UNITS.join("|")})s?\\b`);

/** "3 clients" */
const CLIENTS = /\b[1-9]\d*\+? clients?\b/g;

/** Everything in a frame that has a tooltip. What moves about keeps the turn that it had where it was first seen. */
export function listSights(ships: ShipHit[], scenery: readonly ScenicHit[], before: Sight[], now?: number): Sight[] {
  const vessels = ships.map(({ key, port, expected, conn, reach, home, ...box }): Sight => ({
    key, kind: "Vessels", area: inPicture(box), row: home.y, column: home.x, turn: home.x,
    // A process that is started again is another one, with another key.
    lines: berthLines({ port, expected, conn, reach }, now), age: 0,
    gist: berthLines({ port, expected, conn: conn && { ...conn, clients: conn.clients && 1 }, reach }).join(),
    addresses: [...(conn ? [`${conn.proto} ${conn.local}`] : []), ...(expected.length ? [berthKey(port)] : [])]
  }));
  const others = scenery.map(({ key, lines, ...box }): Sight => {
    const { kind, row } = SCENERY.find(({ prefix }) => key.startsWith(prefix)) ?? SCENERY[2];
    const known = kind === "Scenery" ? before.find((sight) => sight.key === key) : undefined;
    const column = box.x + box.w / 2;
    const words = lines.join();
    const [, count, unit] = AGE.exec(words) ?? [];
    return {
      key, kind, lines, area: inPicture(box), row, column, turn: known?.turn ?? column, addresses: [],
      gist: words.replace(AGE, "").replace(CLIENTS, "clients"), age: 100 * UNITS.indexOf(unit) + Number(count ?? 1)
    };
  });
  return [...vessels, ...others].filter(({ area }) => area.w > 0 && area.h > 0).sort(inOrder);
}

export function inOrder(one: Sight, other: Sight) {
  return SIGHT_KINDS.indexOf(one.kind) - SIGHT_KINDS.indexOf(other.kind) || one.row - other.row || one.turn - other.turn;
}

/** Cuts off what is beyond the edges of the scene. */
export function inPicture({ x, y, w, h }: Area): Area {
  const [left, top] = [Math.max(0, x), Math.max(SKY_TOP, y)];
  return { x: left, y: top, w: Math.min(PIXEL_W, x + w) - left, h: Math.min(PIXEL_H, y + h) - top };
}

/** What is said of a sight. */
export function wordsOf({ lines }: Sight) {
  return lines.join(", ").replace(/ +/g, " ");
}

/** Where a key leads from here, if it is one that leads anywhere. Past the last sight, it stays there. */
export function sightAfter(key: string, here: Sight, sights: Sight[]): Sight | undefined {
  const at = sights.indexOf(here);
  switch (key) {
    case "ArrowRight": return sights[at + 1] ?? here;
    case "ArrowLeft": return sights[at - 1] ?? here;
    case "ArrowDown": return nearest(here, sights.filter(({ row }) => row > here.row));
    case "ArrowUp": return nearest(here, sights.filter(({ row }) => row < here.row));
    case "Home": return sights[0];
    case "End": return sights.at(-1);
  }
}

/** The nearest one in the nearest row. */
function nearest(here: Sight, sights: Sight[]) {
  const distance = ({ row, column }: Sight) => Math.abs(row - here.row) * PIXEL_W + Math.abs(column - here.column);
  return sights.reduce((best, sight) => distance(sight) < distance(best) ? sight : best, sights[0] ?? here);
}

/**
 * Who takes over the keyboard from a sight that is gone: a new process at the same address, the berth or the server of the
 * same expected port, or else the next of its kind, the one before, or anyone.
 */
export function heirOf(gone: Sight, before: Sight[], sights: Sight[]): Sight | undefined {
  const at = before.indexOf(gone);
  const others = [...before.slice(at + 1), ...before.slice(0, at).reverse()].filter(({ kind }) => kind === gone.kind);
  const find = (key: string) => sights.find((sight) => sight.key === key);
  return gone.addresses.map((address) => sights.find(({ addresses }) => addresses.includes(address))).find(Boolean)
    ?? find(others.find(({ key }) => find(key))?.key ?? "")
    ?? sights[0];
}
