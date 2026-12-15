import { type Conn, connKey } from "../types";
import type { ShipHit } from "./boats";
import { drawPixelText, PALETTE, pixelTextWidth, type TimeOfDay } from "./palette";

type ForwardListener = Conn & { forward: NonNullable<Conn["forward"]> };

export function isForwardListener(conn: Conn): conn is ForwardListener {
  return conn.proto === "TCP" && conn.state === "LISTEN" && !!conn.forward;
}

type Pixel = (x: number, y: number, w: number, h: number, color: string) => void;

const hullTrim = {
  ssh: "#c86457",
  socks: "#deb563",
  kubectl: "#4b91ad",
  marked: "#6c9d87"
};
const bulbs = ["#ffc86d", "#ff938c", "#8fdbcb", "#f4a6c1"];

function drawParty(pixel: Pixel, frame: number, night: boolean) {
  const beat = Math.floor(frame / 12);
  // A festoon runs from the stern stanchion to the flying bridge.
  pixel(3, -16, 1, 15, PALETTE.mast);
  pixel(4, -16, 5, 1, PALETTE.window);
  pixel(9, -15, 11, 1, PALETTE.window);
  pixel(20, -16, 5, 1, PALETTE.window);
  pixel(25, -17, 4, 1, PALETTE.window);
  for (let i = 0; i < bulbs.length; i++) {
    const x = 5 + 6 * i;
    const y = i === 1 || i === 2 ? -14 : -15;
    pixel(x, y, 2, 1, bulbs[(i + Math.floor(beat / 2)) % bulbs.length]);
    if (night) pixel(x, 7 + i % 2, 2, 1, "rgba(255,207,157,0.42)");
  }

  // The DJ wears over-ear headphones and cues a record at the stern.
  const nod = beat % 2;
  pixel(7, -10 + nod, 4, 1, PALETTE.ropeColor);
  pixel(7, -9 + nod, 4, 2, "#634153");
  pixel(8, -9 + nod, 2, 2, PALETTE.workerSkin);
  pixel(8, -7 + nod, 3, 4, "#f4a6c1");
  pixel(11, -6 + nod, 2, 1, PALETTE.workerSkin);
  pixel(5, -3, 9, 3, PALETTE.window);
  pixel(5, -4, 9, 1, "#b4c9c4");
  pixel(6, -4, 2, 1, PALETTE.window);
  pixel(11, -4, 2, 1, PALETTE.window);

  // Two different steps keep the little figures legible when the frame is paused.
  for (let i = 0; i < 2; i++) {
    const x = 16 + i * 6;
    const step = (beat + i * 2) % 4;
    const lean = step < 2 ? 0 : 1;
    const skin = i === 0 ? "#aa7555" : PALETTE.workerSkin;
    pixel(x + lean, -8, 2, 1, PALETTE.ropeColor);
    pixel(x + lean, -7, 2, 2, skin);
    pixel(x, -5, 2, 3, i === 0 ? bulbs[2] : bulbs[0]);
    pixel(x - 1, -5, 1, 1, skin);
    pixel(x + 2, -5, 1, 1, skin);
    pixel(x - 2, step < 2 ? -6 : -4, 1, 1, skin);
    pixel(x + 3, step % 2 === 0 ? -6 : -4, 1, 1, skin);
    pixel(x - lean, -2, 1, 2, PALETTE.window);
    pixel(x + 1, -2, 1, 2, PALETTE.window);
  }
}

export function drawClubYacht(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, conn: ForwardListener,
  selectedKey: string | null, frame: number, facingRight: boolean, timeOfDay: TimeOfDay
): ShipHit {
  const width = 54;
  const left = cx - width / 2;
  const pixel: Pixel = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(left + (facingRight ? x : width - x - w), cy + y, w, h);
  };
  const active = (conn.clients ?? 0) > 0;
  const idle = conn.clients === 0;
  const night = timeOfDay === "dusk" || timeOfDay === "night" || timeOfDay === "dawn";
  if (active) {
    // Broken lines of prop wash narrow into the stern.
    const phase = Math.floor(frame / 4) % 3;
    for (let i = 0; i < 5; i++) {
      const x = -2 - i * 4 - phase;
      const foam = i < 2 ? "#c2e1d8" : "rgba(183,220,213,0.55)";
      pixel(x, 4 - Math.floor(i / 2), 3, 1, foam);
      pixel(x - 2, 5 + Math.floor(i / 2), 3, 1, foam);
    }
  } else if (idle) {
    // The tender line sags from the stern cleat to a striped mooring buoy.
    pixel(-11, 3, 3, 3, PALETTE.hullRed);
    pixel(-11, 4, 3, 1, "#f2e8cf");
    pixel(-8, 4, 6, 1, PALETTE.ropeColor);
    pixel(-2, 3, 3, 1, PALETTE.ropeColor);
    pixel(1, 2, 2, 1, PALETTE.ropeColor);
  }

  const trim = hullTrim[conn.forward.kind];
  const ivory = "#fff0ce";
  const shade = "#d6cfb4";
  // A long low hull with a clipped transom, teak deck and rising bow.
  pixel(1, 0, 52, 2, ivory);
  pixel(50, -1, 4, 1, ivory);
  pixel(2, 2, 49, 2, ivory);
  pixel(3, 4, 45, 1, shade);
  pixel(5, 5, 40, 1, PALETTE.window);
  pixel(2, -1, 48, 1, "#a57e5b");
  pixel(4, 3, 44, 1, trim);
  for (let x = 26; x < 44; x += 4) pixel(x, 1, 2, 1, PALETTE.window);

  // Raked wheelhouse, overhanging flybridge and a signal pennant.
  pixel(26, -7, 15, 6, ivory);
  pixel(41, -5, 3, 4, ivory);
  pixel(44, -3, 2, 2, ivory);
  pixel(28, -6, 7, 3, PALETTE.window);
  pixel(36, -6, 4, 3, PALETTE.window);
  pixel(40, -4, 2, 1, PALETTE.window);
  pixel(24, -8, 17, 1, shade);
  pixel(27, -9, 11, 1, ivory);
  pixel(29, -16, 1, 7, PALETTE.mast);
  pixel(30, -16, 4, 2, trim);
  pixel(30, -14, 2, 1, trim);
  pixel(47, -3, 1, 2, shade);
  pixel(51, -3, 1, 2, shade);
  pixel(47, -4, 5, 1, ivory);

  if (active) drawParty(pixel, frame + conn.port % 24, night);

  const key = connKey(conn);
  const hit = { key, x: left - 1, y: cy - 18, w: width + 2, h: 30, conn };
  if (key === selectedKey) {
    ctx.strokeStyle = "#ffe9a8";
    ctx.lineWidth = 1;
    ctx.strokeRect(hit.x, hit.y, hit.w, 25);
  }
  const port = String(conn.port);
  const labelX = cx - Math.floor(pixelTextWidth(port) / 2);
  drawPixelText(ctx, port, labelX, cy + 7, night ? "#f4ebcf" : "#241a10");
  return hit;
}
