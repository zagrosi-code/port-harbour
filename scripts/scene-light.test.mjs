// Daylight, weather and the few paints that shine by themselves.
import assert from "node:assert/strict";
import test from "node:test";
import { missing } from "./berths.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { openPaper } from "./scene-paper.mjs";

const shining = ({ PALETTE: p }) => [p.windowGlow, p.lampGlow, ...p.neon];
const THEMES = ["mediterranean", "scandinavian", "tokyo", "caribbean"];

/** Which of the shining colours each still layer of a town has at this hour, painted before the light of the hour falls on it */
function shineOf(harbour, { count, theme, hour }) {
  const { clock, scene, takeCalls } = harbour;
  clock.date.setHours(hour);
  const conns = Array.from({ length: count }, (_, i) => listener(3000 + i, `${["postgres", "node", "ssh"][i % 3]}-${i}`));
  const layers = scene.createStillLayers()(scene.buildSkyline(conns, theme), [], [], scene.getSmoothSky(), scene.getTimeOfDay(), theme, false);
  const names = new Map(Object.entries(layers).map(([name, canvas]) => [canvas.name, name]));
  const bright = new Map(shining(scene).map((color) => [scene.parseColor(color).join(), color]));
  const [colors, seen] = [new Map(), new Map()];
  for (const call of takeCalls("scenery")) {
    const [, canvas, color, box] = /^(\w+)\.fill(?:Style = (.*)|Rect\((.*)\))$/.exec(call) ?? [];
    if (color) colors.set(canvas, /^(#|rgb\()/.test(color) ? bright.get(scene.parseColor(color).join()) : undefined);
    if (!box || !colors.get(canvas)) continue;
    const [x, y, w, h] = box.split(",").map(Number);
    if (w > 0 && h > 0 && x < 640 && y < 360 && x + w > 0 && y + h > 0) seen.set(names.get(canvas), (seen.get(names.get(canvas)) ?? new Set()).add(colors.get(canvas)));
  }
  return seen;
}

test("by day nothing in any town has the colour of a light", () => {
  const harbour = openHarbour();
  assert.deepEqual(Object.keys(harbour.scene.THEMES).sort(), THEMES.toSorted());
  for (const theme of THEMES) for (const count of [1, 7, 18, 30]) {
    assert.deepEqual(shineOf(harbour, { count, theme, hour: 12 }), new Map(), `${theme}, ${count} programs`);
  }
});

test("after dark the windows and the lamps of every town shine, and the neon of one", () => {
  const harbour = openHarbour();
  const { PALETTE } = harbour.scene;
  for (const theme of THEMES) for (const count of [1, 13, 30]) {
    const seen = shineOf(harbour, { count, theme, hour: 23 });
    const what = `${theme}, ${count} programs`;
    // The sky and the water have none, for no light stands there.
    assert.deepEqual([...seen.keys()].filter((layer) => !["townLayer", "quayLayer"].includes(layer)), [], what);
    const all = new Set([...seen.values()].flatMap((colors) => [...colors]));
    for (const light of [PALETTE.windowGlow, PALETTE.lampGlow]) assert.ok(all.has(light), `${what}: ${light}`);
    assert.equal(PALETTE.neon.some((color) => all.has(color)), theme === "tokyo", what);
  }
});

test("a window of the palazzo is lit while its container runs, at any hour", () => {
  const { scene } = openHarbour();
  const paint = (running, areLampsLit) => {
    let pixel;
    scene.drawPalazzo({ fillText() {}, fillRect(x, y, w, h) {
      if (x <= 556 && 556 < x + w && y <= 147 && 147 < y + h) pixel = this.fillStyle;
    } }, running, 1, areLampsLit);
    return pixel;
  };
  for (const areLampsLit of [false, true]) {
    assert.notEqual(paint(0, areLampsLit), scene.PALETTE.windowGlow);
    assert.equal(paint(1, areLampsLit), scene.PALETTE.windowGlow);
  }
});

test("night darkens ordinary paint and leaves every shining colour alone", () => {
  const { scene } = openHarbour();
  const lamps = shining(scene);
  const colors = [...new Set([...lamps, ...Object.values(scene.PALETTE).flat(),
    ...lamps.map((color) => `#${(parseInt(color.slice(1), 16) ^ 1).toString(16).padStart(6, "0")}`)])];
  for (const tod of ["day", "night"]) {
    const before = colors.map(scene.parseColor);
    let data = Uint8ClampedArray.from(before.flatMap((rgb) => [...rgb, 255]));
    scene.putInLight({ canvas: { width: colors.length, height: 1 },
      getImageData: () => ({ data: data.slice() }), putImageData: (image) => { data = image.data; } }, scene.skyForTime(tod));
    for (const [i, color] of colors.entries()) {
      const rgb = [...data.slice(i * 4, i * 4 + 3)];
      const label = `${tod}: ${color}`;
      if (tod === "day" || lamps.includes(color)) assert.deepEqual(rgb, before[i], label);
      else assert.ok(rgb.every((c, k) => c <= before[i][k]) && rgb.some((c, k) => c < before[i][k]), label);
    }
  }
});

test("what moves in the town lies in the light of the hour as the town does, and only its people stay bright", () => {
  const { scene, clock } = openHarbour();
  // One of them has several ports, and with them a tower. On this day a flag flies from it.
  const conns = [...Array.from({ length: 8 }, (_, i) => listener(3000 + i, `service-${i}`)), listener(4000, "service-0"), listener(4001, "service-0")];
  const front = scene.buildSkyline(conns, "mediterranean").filter(({ back }) => !back);
  clock.date.setDate(13);
  scene.markNewProcesses(conns, new Set());
  const parts = {
    "the bridge": (ctx, lit) => scene.drawBridge(ctx, front, true, lit),
    "its bunting": (ctx, lit) => scene.drawBunting(ctx, front, lit),
    "the flags": (ctx, lit) => scene.drawFlags(ctx, 0, lit),
    "the palms": (ctx, lit) => scene.drawQuayside(ctx, 0, "day", "caribbean", lit),
    "a crane": (ctx, lit) => scene.drawConstructionCranes(ctx, front, true, lit),
    "the flag of the pirates": (ctx, lit) => scene.drawPirateFlag(ctx, front, lit)
  };
  /** What it is painted with, but for what one can see through */
  const colorsOf = (draw, tod) => {
    const { ctx, pixels } = openPaper();
    draw(ctx, scene.inLight(scene.skyForTime(tod)));
    return new Set([...pixels.values()].filter((color) => !color.startsWith("rgba")));
  };
  for (const [what, draw] of Object.entries(parts)) {
    const [noon, night] = ["day", "night"].map((tod) => colorsOf(draw, tod));
    assert.ok(night.size, what);
    assert.deepEqual([...night].filter((color) => noon.has(color)).sort(), what === "the bridge" ? ["#3a5a78", "#e2b692"] : [], what);
  }
});

test("no aurora and no shooting star shines through the clouds", () => {
  const { scene, clock } = openHarbour();
  clock.date.setHours(23);
  for (const weather of ["clear", "rain", "storm", "fog"]) {
    const { ctx, pixels } = openPaper();
    scene.drawNightSky(ctx, 30, "night", scene.getSmoothSky(false, weather));
    assert.equal(pixels.size > 0, weather === "clear", weather);
  }
});

test("clouded skies lose their blue and hide both sun and moon", () => {
  const { scene, clock, document } = openHarbour();
  let sky;
  document.createElement = () => {
    const paint = new Set();
    const canvas = { paint, disc: false };
    const ctx = {
      canvas, translate() {}, fillText() {}, putImageData() {}, getImageData: () => ({ data: [] }),
      fillRect(x, y, w, h) {
        if (w <= 0 || h <= 0 || x >= 640 || x + w <= 0) return;
        if (this.fillStyle === sky.sunColor || this.fillStyle === "#f4f4ff") canvas.disc = true;
        if (y < 78 && y + h > 0) paint.add(this.fillStyle);
      }
    };
    canvas.getContext = () => ctx;
    return canvas;
  };
  for (const theme of Object.keys(scene.THEMES)) for (let hour = 0; hour < 24; hour++) {
    clock.date.setHours(hour, 30);
    for (const weather of ["clear", "rain", "storm", "fog"]) {
      sky = scene.getSmoothSky(false, weather);
      const { skyLayer: { paint, disc } } = scene.createStillLayers()([], [], [], sky, scene.getTimeOfDay(), theme, false);
      const label = `${theme}, ${weather} at ${hour}:30`;
      assert.equal(disc, weather === "clear", label);
      const blue = [...paint].filter((color) => {
        const [r, , b] = scene.parseColor(color);
        return b - r > 40;
      });
      if (weather !== "clear") assert.deepEqual(blue, [], label);
      else if (hour === 12) assert.ok(blue.length, label);
    }
  }
});

test("the picture shows the harbour without counts or a small map", async () => {
  const { visit } = openHarbour();
  const conns = [3000, 3001, 3002].map((port) => listener(port, "node"));
  const containers = ["app", "db"].map((name) => ({ id: name, name, image: name, status: "Up", state: "running", ports: [] }));
  const view = await visit({ snapshot: { conns }, expected: [missing(4000), missing(4001)], docker: { containers, images: [] },
    recentEvents: [{ action: "start", id: "app", name: "app" }] });
  try {
    const words = [...view.frame().matchAll(/\.fillText\((.*),[^,]+,[^,]+\)$/gm)].map((m) => m[1]);
    assert.ok(words.length, "it does have words");
    assert.doesNotMatch(words.join("\n"), /listen|expected|containers|clients|Port Harbour/i);
  } finally { await view.close(); }
});
