import type { Conn } from "../types";
import type { TimeOfDay } from "./palette";

/** Where a vessel can be pointed at. */
export interface ShipHit {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  conn: Conn;
}

export type VesselType = "trawler" | "sailboat" | "motorboat" | "tanker" | "yacht";

/** A vessel, and where it is in this frame. */
export interface Vessel {
  conn: Conn;
  type: VesselType;
  /** Its place in line. */
  berth: number;
  /** The middle of its berth, before the waves lift the vessel. */
  cx: number;
  cy: number;
  /** The left end of its deck. */
  x: number;
  y: number;
  width: number;
  clients: number;
  /** The frame that its motion has come to. */
  tick: number;
  facingRight: boolean;
  selected: boolean;
  hit: ShipHit;
}

export type DrawVessel = (ctx: CanvasRenderingContext2D, vessel: Vessel, timeOfDay: TimeOfDay) => void;

export function drawSelectionRing(ctx: CanvasRenderingContext2D, { selected, hit, width }: Vessel, height: number) {
  if (!selected) return;
  ctx.strokeStyle = "#ffe9a8";
  ctx.lineWidth = 1;
  ctx.strokeRect(hit.x, hit.y, width + 1, height);
}

export function drawPortLabel(ctx: CanvasRenderingContext2D, { conn, cx }: Vessel, y: number) {
  ctx.fillStyle = "#241a10";
  ctx.font = "5px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(String(conn.port), cx, y);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

export function portFlagColor(port: number): string {
  if (port < 1024) return "#e25c66";
  if (port < 49152) return "#e8c25a";
  return "#5fa371";
}
