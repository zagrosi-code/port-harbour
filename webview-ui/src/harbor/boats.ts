import { type Conn, connKey } from "../types";
import { darken, drawPixelText, PALETTE, PIXEL_W, ZONE } from "./palette";
import { type Building } from "./skyline";
import type { TimeOfDay } from "./palette";
import { drawClubYacht, isForwardListener } from "./yacht";

export interface ShipHit {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  conn: Conn;
}

function drawTanker(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, shipW: number,
  conn: Conn, selectedKey: string | null, frame: number, idx: number, anchored: boolean
): ShipHit {
  const wave = waveAt(cx, frame);
  const bob = anchored ? wave * 0.2 : wave * 0.7;
  const y = cy + bob;
  const x = cx - Math.floor(shipW / 2);
  // Low flat hull, long
  ctx.fillStyle = "#3a2c1c";
  ctx.fillRect(x, y, shipW, 4);
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x, y + 3, shipW, 1);
  // Deck pipes
  ctx.fillStyle = "#5a4a3a";
  for (let i = 2; i < shipW - 4; i += 3) {
    ctx.fillRect(x + i, y - 1, 1, 1);
  }
  // Cabin at rear
  ctx.fillStyle = "#cfd4d4";
  ctx.fillRect(x + shipW - 8, y - 4, 6, 4);
  ctx.fillStyle = PALETTE.window;
  ctx.fillRect(x + shipW - 7, y - 3, 4, 2);
  // Mast
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x + shipW - 5, y - 8, 1, 4);
  ctx.fillStyle = portFlagColor(conn.port);
  ctx.fillRect(x + shipW - 4, y - 8, 3, 2);
  if (connKey(conn) === selectedKey) {
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1, y - 9, shipW + 1, 14);
  }
  ctx.fillStyle = "#241a10";
  ctx.font = "5px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(String(conn.port), cx, y + 5);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  void idx;
  return { key: connKey(conn), x: x - 1, y: y - 9, w: shipW + 1, h: 15, conn };
}

function drawSailboat(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, shipW: number,
  conn: Conn, selectedKey: string | null, frame: number, idx: number, anchored: boolean
): ShipHit {
  const wave = waveAt(cx, frame);
  const bob = anchored ? wave * 0.3 : wave * 1.0;
  const y = cy + bob;
  shipW = Math.min(28, shipW);
  const x = cx - Math.floor(shipW / 2);
  // Hull v-shape
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + 2, y, shipW - 4, 1);
  ctx.fillStyle = "#3a5a78";
  ctx.fillRect(x + 3, y + 1, shipW - 6, 2);
  ctx.fillRect(x + 5, y + 3, shipW - 10, 1);
  // Mast
  const mastX = x + Math.floor(shipW / 2);
  ctx.fillStyle = "#241a10";
  ctx.fillRect(mastX, y - 16, 1, 16);
  // Main sail triangle
  ctx.fillStyle = "#ffffff";
  for (let dy = 0; dy < 14; dy++) {
    const span = 10 - Math.floor(dy * 0.6);
    if (span <= 0) break;
    ctx.fillRect(mastX + 1, y - 14 + dy, span, 1);
  }
  // Sail line shadow
  ctx.fillStyle = "rgba(0,0,0,0.1)";
  for (let dy = 0; dy < 14; dy += 4) {
    ctx.fillRect(mastX + 1, y - 14 + dy, 8 - dy, 1);
  }
  // Jib (front sail)
  for (let dy = 0; dy < 8; dy++) {
    const span = 5 - Math.floor(dy * 0.5);
    if (span <= 0) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(mastX - 1 - span, y - 8 + dy, span, 1);
  }
  if (connKey(conn) === selectedKey) {
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1, y - 17, shipW + 1, 22);
  }
  ctx.fillStyle = "#241a10";
  ctx.font = "5px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(String(conn.port), cx, y + 5);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  void idx;
  return { key: connKey(conn), x: x - 1, y: y - 17, w: shipW + 1, h: 22, conn };
}

function drawYacht(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, shipW: number,
  conn: Conn, selectedKey: string | null, frame: number, idx: number, anchored: boolean
): ShipHit {
  const wave = waveAt(cx, frame);
  const bob = anchored ? wave * 0.2 : wave * 0.8;
  const y = cy + bob;
  const x = cx - Math.floor(shipW / 2);
  // Sleek white hull
  ctx.fillStyle = "#f0f0f0";
  ctx.fillRect(x + 2, y, shipW - 4, 2);
  ctx.fillRect(x + 1, y + 1, shipW - 2, 2);
  ctx.fillRect(x, y + 2, shipW, 1);
  // Cyan stripe
  ctx.fillStyle = "#00f5ff";
  ctx.fillRect(x + 2, y + 2, shipW - 4, 1);
  // Cabin (raked)
  ctx.fillStyle = "#3a3a3a";
  ctx.fillRect(x + 4, y - 4, shipW - 10, 4);
  ctx.fillStyle = "#00d4ff";
  ctx.fillRect(x + 5, y - 3, shipW - 12, 3);
  // Bow rail
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x + 2, y - 1, 1, 1);
  ctx.fillRect(x + shipW - 3, y - 1, 1, 1);
  // Antenna
  ctx.fillRect(x + Math.floor(shipW / 2), y - 9, 1, 5);
  ctx.fillStyle = portFlagColor(conn.port);
  ctx.fillRect(x + Math.floor(shipW / 2) + 1, y - 9, 2, 2);
  if (connKey(conn) === selectedKey) {
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1, y - 10, shipW + 1, 14);
  }
  ctx.fillStyle = "#241a10";
  ctx.font = "5px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(String(conn.port), cx, y + 4);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  void idx;
  return { key: connKey(conn), x: x - 1, y: y - 10, w: shipW + 1, h: 14, conn };
}

function drawBoatWakes(
  ctx: CanvasRenderingContext2D,
  boatPositions: { cx: number; cy: number; active: boolean }[]
) {
  for (const b of boatPositions) {
    if (!b.active) continue;
    const cx = b.cx;
    const cy = b.cy + 4;
    const rx = 16;
    const ry = 5;
    for (let dx = -rx; dx <= rx; dx++) {
      for (let dy = -ry; dy <= ry; dy++) {
        const d = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        if (d > 1) continue;
        const a = (1 - d) * 0.22;
        if (a < 0.05) continue;
        ctx.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
        ctx.fillRect(cx + dx, cy + dy, 1, 1);
      }
    }
    for (let i = 0; i < 6; i++) {
      const tx = cx - 14 - i * 3;
      if (tx < 0) break;
      const off = i + 1;
      ctx.fillStyle = `rgba(255,255,255,${(0.4 - i * 0.05).toFixed(2)})`;
      ctx.fillRect(tx, cy - off, 2, 1);
      ctx.fillRect(tx, cy + off, 2, 1);
    }
  }
}

// Wave field: sum of 3 sines. Used both for visual waves and ship bob.
function waveAt(x: number, frame: number): number {
  return (
    Math.sin(x * 0.045 + frame * 0.06) * 3.0 +
    Math.sin(x * 0.11 - frame * 0.04) * 1.8 +
    Math.sin(x * 0.19 + frame * 0.09) * 0.8
  );
}

const boatSlots = 6;
const reducedMotion = typeof matchMedia === "function"
  ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;

function chooseBoats(buildings: Building[], listeners: Conn[], selectedKey: string | null): Conn[] {
  const boats: Conn[] = [];
  const keys = new Set<string>();
  function add(conn: Conn) {
    const key = connKey(conn);
    if (!keys.has(key)) {
      keys.add(key);
      boats.push(conn);
    }
  }

  // A process can own several independent forwards. Ordinary ships still
  // represent a process, in the skyline's original order.
  for (const conn of listeners) {
    if (isForwardListener(conn)) add(conn);
    if (boats.length === boatSlots) break;
  }
  for (const building of buildings) {
    if (boats.length === boatSlots) break;
    const representative = building.ports.find(conn => !isForwardListener(conn));
    if (representative) add(representative);
  }
  if (selectedKey && !keys.has(selectedKey)) {
    const selected = listeners.find(conn => connKey(conn) === selectedKey);
    if (selected) {
      if (boats.length === boatSlots) boats.pop();
      boats.push(selected);
    }
  }
  return boats;
}

export function drawBoats(
  ctx: CanvasRenderingContext2D,
  buildings: Building[],
  clients: ReadonlyMap<Conn, number>,
  selectedKey: string | null,
  frame: number,
  timeOfDay: TimeOfDay,
  listeners = buildings.flatMap(b => b.ports)
): ShipHit[] {
  const boats = chooseBoats(buildings, listeners, selectedKey);
  if (boats.length === 0) return [];
  const slotW = (PIXEL_W - 110) / boats.length;
  const positions = boats.map((conn, i) => {
    const yacht = isForwardListener(conn);
    const traffic = clients.get(conn) ?? conn.clients ?? 0;
    const tick = yacht && reducedMotion?.matches ? 0 : frame;
    const phase = (tick + i * 47) * 0.01;
    const drift = traffic > 0 ? (yacht ? 18 : 10) : (yacht ? 0 : 3);
    const cx = Math.floor(8 + slotW * (i + 0.5) + Math.sin(phase) * drift);
    const cy = ZONE.waterTop + (i % 2 === 0 ? 16 : 38);
    return { conn, cx, cy, traffic, tick, phase, active: !yacht && traffic > 0 };
  });
  drawBoatWakes(ctx, positions);

  return positions.map(({ conn, cx, cy, traffic, tick, phase }, i) => {
    if (isForwardListener(conn)) {
      const cruising = traffic > 0;
      const waterline = cy + (cruising ? 7 : 0) + Math.round(waveAt(cx, tick) * (cruising ? 0.5 : 0.15));
      return drawClubYacht(ctx, cx, waterline, conn, selectedKey, tick, !cruising || Math.cos(phase) >= 0, timeOfDay);
    }
    const width = Math.min(38, 28 + Math.min(traffic, 4) * 2);
    return drawFishingBoat(ctx, cx, cy, width, conn, selectedKey, frame, i, traffic === 0, timeOfDay);
  });
}

type BoatType = "trawler" | "sailboat" | "yacht" | "tanker";

function boatTypeFor(port: number): BoatType {
  if (port < 1024) return "tanker";
  if (port < 5000) return "trawler";
  if (port < 49152) return "sailboat";
  return "yacht";
}

function drawFishingBoat(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  shipW: number,
  conn: Conn,
  selectedKey: string | null,
  frame: number,
  idx: number,
  anchored: boolean,
  timeOfDay: TimeOfDay
): ShipHit {
  const btype = boatTypeFor(conn.port);
  if (btype === "tanker") return drawTanker(ctx, cx, cy, shipW + 6, conn, selectedKey, frame, idx, anchored);
  if (btype === "sailboat") return drawSailboat(ctx, cx, cy, shipW, conn, selectedKey, frame, idx, anchored);
  if (btype === "yacht") return drawYacht(ctx, cx, cy, shipW, conn, selectedKey, frame, idx, anchored);
  // trawler = original
  // Boats ride the wave at their position. Anchored boats only sway gently.
  const wave = waveAt(cx, frame);
  const bob = anchored ? wave * 0.25 : wave * 0.85;
  const y = cy + bob;
  shipW = Math.max(shipW, 30);
  const x = cx - Math.floor(shipW / 2);
  const hullH = 7;
  const palette = [PALETTE.hullBlue, PALETTE.hullRed, PALETTE.hullGreen];
  const hullColor = palette[idx % palette.length];
  const selected = connKey(conn) === selectedKey;

  // Hull silhouette: pointed bow on left, slight stern slope on right
  ctx.fillStyle = hullColor;
  ctx.fillRect(x + 4, y, shipW - 6, hullH - 1);
  ctx.fillRect(x + 2, y + 1, shipW - 4, hullH - 2);
  ctx.fillRect(x + 1, y + 2, shipW - 2, hullH - 3);
  ctx.fillRect(x, y + 3, shipW - 1, hullH - 4);
  // Hull waterline stripe
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x + 4, y + 2, shipW - 8, 1);
  // Dark hull bottom
  ctx.fillStyle = darken(hullColor, 0.4);
  ctx.fillRect(x + 2, y + hullH - 2, shipW - 4, 1);
  // Bumpers (tires)
  ctx.fillStyle = "#1a1410";
  for (let i = 0; i < 3; i++) {
    const bx = x + 6 + i * Math.floor((shipW - 12) / 3);
    ctx.fillRect(bx, y + 3, 2, 2);
  }
  // Deck
  ctx.fillStyle = PALETTE.hullDeck;
  ctx.fillRect(x + 5, y - 1, shipW - 10, 1);
  // Cabin (multi-level: pilot house tall, sleeping bay shorter)
  const cabinW = Math.max(10, Math.floor(shipW * 0.45));
  const cabinX = x + Math.floor(shipW * 0.45) - Math.floor(cabinW * 0.3);
  ctx.fillStyle = PALETTE.hullCabin;
  ctx.fillRect(cabinX, y - 5, cabinW, 4);
  ctx.fillStyle = darken(PALETTE.hullCabin, 0.15);
  ctx.fillRect(cabinX, y - 5, 1, 4);
  // Cabin windows
  ctx.fillStyle = PALETTE.window;
  for (let w = 1; w < cabinW - 1; w += 3) {
    ctx.fillRect(cabinX + w, y - 4, 2, 2);
  }
  // Pilot house (taller box)
  const pilotW = Math.max(4, Math.floor(cabinW * 0.4));
  const pilotX = cabinX + Math.floor(cabinW * 0.55);
  ctx.fillStyle = PALETTE.hullCabin;
  ctx.fillRect(pilotX, y - 9, pilotW, 4);
  ctx.fillStyle = PALETTE.window;
  ctx.fillRect(pilotX + 1, y - 8, pilotW - 2, 2);
  // Cabin trim
  ctx.fillStyle = hullColor;
  ctx.fillRect(cabinX - 1, y - 6, cabinW + 2, 1);
  ctx.fillRect(pilotX - 1, y - 10, pilotW + 2, 1);
  // Mast + rigging
  const mastX = pilotX + Math.floor(pilotW / 2);
  ctx.fillStyle = PALETTE.mast;
  ctx.fillRect(mastX, y - 16, 1, 7);
  // Rigging lines
  ctx.strokeStyle = "rgba(36,26,16,0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mastX, y - 14);
  ctx.lineTo(x + 6, y - 2);
  ctx.moveTo(mastX, y - 14);
  ctx.lineTo(x + shipW - 4, y - 2);
  ctx.stroke();
  // Flag (pennant flaps in wind). Boats 0 and 3 fly Kurdistan flag.
  const flapPhase = Math.sin(frame * 0.15 + cx) * 0.5 + 0.5;
  const flagWidth = 3 + Math.round(flapPhase * 2);
  const isKurdish = idx === 0 || idx === 3;
  if (isKurdish) {
    // 3-stripe Kurdish flag (red/white/green) + tiny yellow sun
    ctx.fillStyle = "#e25c66";
    ctx.fillRect(mastX + 1, y - 16, flagWidth, 1);
    ctx.fillStyle = "#f0f0f0";
    ctx.fillRect(mastX + 1, y - 15, flagWidth, 1);
    ctx.fillStyle = "#5fa371";
    ctx.fillRect(mastX + 1, y - 14, flagWidth, 1);
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(mastX + 1 + Math.floor(flagWidth / 2), y - 15, 1, 1);
  } else {
    ctx.fillStyle = portFlagColor(conn.port);
    ctx.fillRect(mastX + 1, y - 16, flagWidth, 2);
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.fillRect(mastX + flagWidth, y - 15, 1, 1);
  }
  // Boat name (short) painted on hull side
  const boatName = conn.process.slice(0, 6).toUpperCase();
  drawPixelText(ctx, boatName, x + 4, y + hullH - 2, "rgba(255,255,255,0.4)");
  // Mast lantern lit at night/dusk
  if (timeOfDay === "night" || timeOfDay === "dusk" || timeOfDay === "dawn") {
    ctx.fillStyle = "#ffde3c";
    ctx.fillRect(mastX, y - 11, 1, 1);
    ctx.fillStyle = "rgba(255,222,60,0.3)";
    ctx.fillRect(mastX - 1, y - 12, 3, 3);
  }
  // Selection ring
  if (selected) {
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 1, y - 17, shipW + 1, hullH + 18);
  }
  // Rope from stern to seawall bollard
  ctx.strokeStyle = PALETTE.ropeColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + shipW - 2, y + 2);
  ctx.lineTo(x + shipW + 6, ZONE.seawallTop + 3);
  ctx.stroke();
  // Bollard
  ctx.fillStyle = "#241a10";
  ctx.fillRect(x + shipW + 5, ZONE.seawallTop, 2, 3);
  // Port number label
  ctx.fillStyle = "#241a10";
  ctx.font = "5px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(String(conn.port), cx, y + hullH + 1);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  return {
    key: connKey(conn),
    x: x - 1,
    y: y - 17,
    w: shipW + 2,
    h: hullH + 18,
    conn
  };
}

function portFlagColor(port: number): string {
  if (port < 1024) return "#e25c66";
  if (port < 49152) return "#e8c25a";
  return "#5fa371";
}
