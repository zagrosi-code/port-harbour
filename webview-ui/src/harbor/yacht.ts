import { PALETTE } from "./palette";
import { DARK, inksOf, paint, sprite, WOOD } from "./sprites";
import { BOTTOM, drawMast, type DrawVessel, IVORY, IVORY_SHADE, type Pixel, type Vessel, windowColor } from "./vessel";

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

/** What a yacht has behind it: prop wash under way, and its mooring when nobody is aboard. */
export function drawWash(pixel: Pixel, { clients, tick }: Vessel) {
  if (clients) {
    // Broken lines of prop wash narrow into the stern.
    const phase = Math.floor(tick / 4) % 3;
    for (let i = 0; i < 5; i++) {
      const x = -2 - i * 4 - phase;
      const foam = i < 2 ? "#c2e1d8" : "rgba(183,220,213,0.55)";
      pixel(x, 5 - Math.floor(i / 2), 3, 1, foam);
      pixel(x - 2, 6 + Math.floor(i / 2), 3, 1, foam);
    }
  } else if (clients === 0) {
    // The tender line sags from the stern to a striped mooring buoy.
    pixel(-9, 4, 3, 3, PALETTE.hullRed);
    pixel(-9, 5, 3, 1, "#f2e8cf");
    pixel(-6, 5, 4, 1, PALETTE.ropeColor);
    pixel(-2, 4, 4, 1, PALETTE.ropeColor);
  }
}

/** The same mooring at its full size. The line goes up to the stern. */
export function drawMooring(pixel: Pixel) {
  pixel(-10, 8, 4, 4, PALETTE.hullRed);
  pixel(-10, 9, 4, 1, "#f2e8cf");
  pixel(-6, 10, 4, 1, PALETTE.ropeColor);
  pixel(-2, 9, 3, 1, PALETTE.ropeColor);
  pixel(1, 8, 2, 1, PALETTE.ropeColor);
  pixel(3, 7, 1, 1, PALETTE.ropeColor);
}

/** A forward, with a party aboard while it is in use. */
export const drawClubYacht: DrawVessel = (pixel, { conn, clients, tick }, night) => {
  const glass = windowColor(night);
  const trim = hullTrim[conn.forward?.kind ?? "marked"];
  // A long low hull with a clipped transom, teak deck and rising bow.
  pixel(1, 0, 52, 3, IVORY);
  pixel(50, -1, 4, 1, IVORY);
  pixel(2, 3, 49, 2, IVORY);
  pixel(3, 5, 45, 1, IVORY_SHADE);
  pixel(5, 6, 40, 1, PALETTE.window);
  pixel(2, -1, 48, 1, "#a57e5b");
  pixel(26, 4, 22, 1, trim);
  for (let x = 27; x < 45; x += 4) pixel(x, 2, 2, 1, glass);

  // Raked wheelhouse, overhanging flybridge and a signal pennant.
  pixel(26, -7, 15, 6, IVORY);
  pixel(41, -5, 3, 4, IVORY);
  pixel(44, -3, 2, 2, IVORY);
  pixel(28, -6, 7, 3, glass);
  pixel(36, -6, 4, 3, glass);
  pixel(40, -4, 2, 1, glass);
  pixel(24, -8, 17, 1, IVORY_SHADE);
  pixel(27, -9, 11, 1, IVORY);
  pixel(29, -16, 1, 7, PALETTE.mast);
  pixel(30, -16, 4, 2, trim);
  pixel(30, -14, 2, 1, trim);
  pixel(47, -3, 1, 2, IVORY_SHADE);
  pixel(51, -3, 1, 2, IVORY_SHADE);
  pixel(47, -4, 5, 1, IVORY);

  if (clients) drawParty(pixel, tick + conn.port % 24, night);
};

const YACHT = sprite(34, `
  ....IIIIIIIIIIIIIII..............
  ..wwwwwwwwwwwwwwwwwwwww..........
  ...IGGGGGGGGIGGGGGIII............
  ...IGGGGGGGGIGGGGGGIII...........
  ...IGGGGGGGGIGGGGGGGIIII.........
  ...IGGGGGGGGIGGGGGGGGIIIII.......
  ...IIIIIIIIIIIIIIIIIIIIIIIII.....
  ...IIIIIIIIIIIIIIIIIIIIIIIIIIIwww
  ...wwwwwwwwwwwwwwwwwwwwwwwwwwwwww
`);

/** The same at its full size */
export const drawLargeYacht: DrawVessel = (pixel, vessel, night) => {
  const { conn, clients, tick } = vessel;
  const trim = hullTrim[conn.forward?.kind ?? "marked"];
  drawMast(pixel, vessel, false, 44, -16, 7);
  paint(pixel, YACHT, inksOf(night, { I: IVORY }));
  // A long low hull with a clipped transom, a teak deck and a rising bow
  pixel(2, -1, 66, 1, WOOD);
  pixel(1, 0, 70, 3, IVORY);
  pixel(66, -2, 6, 2, IVORY);
  pixel(2, 3, 67, 3, IVORY);
  pixel(3, 6, 64, 2, trim);
  pixel(4, 8, 61, 1, IVORY_SHADE);
  pixel(5, 9, 58, 1, IVORY_SHADE);
  pixel(6, 10, 55, 1, DARK);
  pixel(8, 11, 51, 4, BOTTOM);
  for (let x = 40; x < 62; x += 6) pixel(x, 3, 3, 1, windowColor(night));
  if (clients) drawLargeParty(pixel, tick + conn.port % 24, night);
};

function drawLargeParty(pixel: Pixel, frame: number, night: boolean) {
  const beat = Math.floor(frame / 12);
  // A festoon runs from a pole at the stern to the flying bridge.
  pixel(4, -20, 1, 19, PALETTE.mast);
  for (let i = 0; i < 32; i++) pixel(5 + i, -20 + Math.round(4 * Math.sin(i / 32 * Math.PI) + i / 11), 1, 1, PALETTE.window);
  for (let i = 0; i < 5; i++) {
    const x = 8 + 6 * i, y = -19 + Math.round(4 * Math.sin((x - 5) / 32 * Math.PI) + (x - 5) / 11);
    pixel(x, y, 2, 2, bulbs[(i + Math.floor(beat / 2)) % bulbs.length]);
    if (night) pixel(x - 1, y - 1, 4, 4, "rgba(255,207,157,0.25)");
  }
  for (let i = 0; i < 3; i++) {
    const x = 9 + i * 9, up = (beat + i * 2) % 4 < 2, skin = i % 2 ? PALETTE.workerSkin : "#aa7555";
    pixel(x, -12 - (up ? 1 : 0), 3, 1, PALETTE.ropeColor);
    pixel(x, -11 - (up ? 1 : 0), 3, 2, skin);
    pixel(x, -9, 3, 5, bulbs[(i + 1) % bulbs.length]);
    pixel(x - 1, up ? -11 : -8, 1, 2, skin);
    pixel(x + 3, up ? -9 : -11, 1, 2, skin);
    pixel(x, -4, 1, 3, PALETTE.window);
    pixel(x + 2, -4, 1, 3, PALETTE.window);
  }
}
