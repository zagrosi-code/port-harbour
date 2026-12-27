// Draws the icon, the icon of the Activity Bar and the banner of the README. usage: node scripts/brand.mjs
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PixelFile } from "./pixelFile.mjs";
import { usual } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const scene = loadWebview(`
  export { paintBands } from "./harbor/backdrop";
  export { LANTERN } from "./harbor/beam";
  export { drawBerths } from "./harbor/boats";
  export { mixColor } from "./harbor/colors";
  export { skyForTime } from "./harbor/daylight";
  export { drawLighthouse } from "./harbor/lighthouse";
  export { pose } from "./harbor/portrait";
  export { lettering } from "./lettering";
  export { beamRows, LETTERS, LIGHTHOUSE } from "./mark";
`, {
  // The lamps take their colours from the style sheets, and here those of the usual look.
  document: { body: {} },
  getComputedStyle: () => ({ getPropertyValue: (name) => usual[name] ?? "" })
});
const BEAM_INKS = Object.fromEntries([..."ABCDEFabcdef"].map((step) => [step, usual[`--beam-${step === step.toUpperCase() ? "" : "edge-"}${step.toLowerCase()}`]]));

const [NIGHT, SEA, INK] = ["#0b1422", "#17305c", "#1a1206"];
const { R: RED, W: WHITE } = scene.LIGHTHOUSE.inks;
const [STONE, IRON] = ["#4a5a78", "#2b211c"];

/** A lighthouse at night, on 16 by 16 cells, so that it is sharp at every size that is shown. */
function icon() {
  const picture = new PixelFile(16, 16, NIGHT);
  // The beam opens in steps from the lamp to the edge, brightest in its middle.
  const [edge, beam, core] = ["#c47a25", "#ffc95e", "#fff0bd"];
  for (const [least, opening, color] of [[1.2, 0.42, edge], [0.7, 0.33, beam], [0.2, 0.16, core]]) {
    for (let x = 6; x < 16; x++) {
      const half = Math.round(least + (x - 6) * opening);
      if (half) picture.rect(x, 3 - half, 1, 2 * half + 1, color);
    }
  }
  picture.rect(0, 13, 16, 3, SEA).rect(9, 14, 5, 1, beam).rect(11, 15, 3, 1, edge).rect(0, 14, 8, 2, STONE);
  picture.rect(2, 0, 3, 1, RED).rect(1, 1, 5, 1, RED).rect(1, 2, 5, 3, IRON).rect(2, 2, 3, 3, "#ffe9a8").rect(3, 3, 1, 1, "#ffffff").rect(0, 5, 7, 1, IRON);
  for (const [x, y, w, color] of [[2, 6, 3, WHITE], [2, 8, 3, RED], [1, 10, 5, WHITE], [1, 12, 5, RED]]) picture.rect(x, y, w, 2, color);
  return picture;
}

/** The same in one colour: the bands are gaps. */
function activityIcon() {
  const picture = new PixelFile(24, 24);
  const box = (x, y, w, h) => picture.rect(x, y, w, h, "#000000");
  box(4, 1, 4, 1);
  box(3, 2, 6, 1);
  box(2, 3, 1, 5);
  box(9, 3, 1, 5);
  box(4, 4, 4, 3);
  box(1, 8, 10, 1);
  box(3, 10, 6, 3);
  box(2, 14, 8, 3);
  box(2, 18, 8, 3);
  box(0, 21, 12, 2);
  for (let x = 12; x < 24; x++) {
    const half = Math.round((x - 10) * 0.42);
    box(x, 5 - half + Math.round((x - 11) * 0.12), 1, 2 * half + 1);
  }
  for (const [x, w] of [[13, 4], [18, 6]]) box(x, 22, w, 1);
  return picture;
}

/** The scene's own drawings, for which a picture stands in for the canvas */
function sceneOn(picture, up = 0) {
  return { fillStyle: NIGHT, fillRect(x, y, w, h) { picture.rect(Math.round(x), Math.round(y) - up, Math.round(w), Math.round(h), this.fillStyle); } };
}

/** The harbour at night: the name in the light of the lighthouse, and vessels in the dark below it */
function banner() {
  const [width, height, horizon, lamp] = [264, 88, 48, 17];
  const picture = new PixelFile(width, height, NIGHT);
  const ctx = sceneOn(picture);
  const sky = scene.skyForTime("night");
  scene.paintBands(ctx, 0, horizon, 6, (t) => scene.mixColor(sky.skyHigh, sky.skyLow, t));
  for (let i = 0; i < 22; i++) picture.rect((i * 47 + 5) % 130, (i * 13 + 3) % 34, 1, 1, "#8a94b8");
  // The town, as far as one sees it in the dark
  for (let x = 0, i = 0; x < width; i++) {
    const [w, h] = [9 + (i * 7) % 6, 5 + (i * 5) % 8];
    picture.rect(x, horizon - h, w, h, ["#22366a", "#2a4076", "#1c2d59"][i % 3]).rect(x, horizon - h, w, 1, "#3b2233");
    for (let window = x + 2; window < x + w - 1; window += 3) if ((window * 7) % 5 < 2) picture.rect(window, horizon - h + 3, 1, 1, "#ffd884");
    x += w;
  }
  picture.put({ rows: scene.beamRows(width - 28, horizon, lamp, { slope: 0.3, sink: 0.1, steps: [60, 130, 212, 300] }), inks: BEAM_INKS }, 28, 0);
  picture.put(scene.lettering("PORT HARBOUR", scene.LETTERS, { "#": INK }, { space: 5 }), 74, 9, 2);
  scene.paintBands(ctx, horizon, height - horizon, 5, (t) => (t < 0.4 ? scene.mixColor(sky.waterShallow, sky.waterMid, t * 2.5) : scene.mixColor(sky.waterMid, sky.waterDeep, (t - 0.4) * 1.6)));
  // The beam on the water, in strokes that grow rarer further down. None runs through the bare masts of the ghost ship.
  const ghost = 127;
  for (let y = horizon; y < height; y += 2) {
    for (let x = 96 + (y * 11) % 17; x < width; x += 11 + (x * 5 + y) % (6 + y - horizon)) {
      if (Math.abs(x + 3 - ghost) > 22) picture.rect(x, y, 4 + (x + y) % 6, 1, y < horizon + 14 ? "#b97826" : "#6b4a1b");
    }
  }
  const vessel = (port, process, traits, middle, deck) => {
    const conn = { port, process, pid: port, proto: "TCP", state: "LISTEN", local: `127.0.0.1:${port}`, remote: "*:*",
      user: "", service: "", ipv6: false, clients: 1, ...traits };
    return scene.pose({ port, conn }, { middle, deck });
  };
  scene.drawBerths(ctx, [
    vessel(3000, "node", { framework: "Vite" }, 72, 70),
    vessel(5173, "node", { leftover: true, clients: 0 }, ghost, 73),
    vessel(5432, "postgres", { container_engine: "docker" }, 182, 70),
    vessel(4000, "node", { framework: "Express" }, 237, 73)
  ], { night: true, still: true });
  // As on a 16th, when the keeper has no parrot with him
  scene.drawLighthouse(sceneOn(picture, scene.LANTERN.y - lamp), 0, "night", new Date(2026, 5, 16));
  return picture;
}

/** What each file of the brand holds, by its path in the repository */
export function brandFiles() {
  return {
    "assets/icon.png": icon().png(8),
    "assets/harbour-activity.svg": activityIcon().svg(),
    "docs/banner.png": banner().png(6)
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [file, data] of Object.entries(brandFiles())) writeFileSync(new URL(`../${file}`, import.meta.url), data);
}
