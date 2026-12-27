// The harbour in windows of every size, on displays of every kind: whole, sharp, and with every vessel in view.
import assert from "node:assert/strict";
import test from "node:test";
import { berths, missing } from "./berths.mjs";
import { inView, platesInView, sail, town } from "./scene-fleet.mjs";
import { openHarbour } from "./scene-harness.mjs";

const widths = [170, 230, 300, 440, 640, 940, 1280, 1920];
const heights = [300, 360, 500, 720, 1000, 1400];
const near = (a, b) => Math.abs(a - b) < 1e-7;

function geometry(canvas, ratio, what) {
  const [x, y, w, h] = ["left", "top", "width", "height"].map((key) => parseFloat(canvas.style[key]));
  const scale = w / canvas.width;
  const pixel = scale * ratio;
  assert.ok(Math.round(pixel) >= 1 && near(pixel, Math.round(pixel)) && near(h * ratio / canvas.height, pixel), `${what}, pixel ${pixel}`);
  for (const offset of [x, y]) assert.ok(near(offset * ratio, Math.round(offset * ratio)), `${what}, offset ${offset}`);
  return { x, y, w, h, scale, columns: canvas.width, rows: canvas.height };
}

for (const ratio of [1, 1.25, 1.5, 2]) test(`every berth is in view in a window of any size, with ${ratio} screen pixels to a pixel of the page`, async () => {
  const { window, visit, scene } = openHarbour();
  window.devicePixelRatio = ratio;
  const view = await visit();
  try {
    for (const count of [1, 24]) {
      const conns = town(count);
      await view.update({ snapshot: { conns } });
      for (const width of widths) for (const height of heights) {
        view.resize(width, height);
        await view.settle();
        const what = `${count} ports in ${width} by ${height}`;
        const { x, y, w, h, scale, columns, rows } = geometry(view.canvas, ratio, what);
        assert.deepEqual([columns, rows], [scene.PIXEL_W, scene.PIXEL_H - scene.SKY_TOP], what);
        assert.ok(x <= 0 && y <= 0 && x + w >= width - 1e-7 && y + h >= height - 1e-7, what);
        const isRoomy = Math.floor(width * ratio / scene.NARROWEST) >= Math.ceil(ratio);
        assert.ok(scale >= 1 || !isRoomy, `${what}, a pixel of the scene is ${scale} of the page`);
        const { hits } = sail(scene, conns);
        assert.equal(hits.length, count, what);
        for (const hit of hits) {
          const left = x + hit.x * scale;
          const top = y + (hit.y - scene.SKY_TOP) * scale;
          assert.ok(left >= 0 && top >= 0 && left + hit.w * scale <= width + 1e-7 && top + hit.h * scale <= height + 1e-7,
            `${what}, port ${hit.port} at ${left},${top}`);
        }
      }
    }
  } finally {
    await view.close();
    scene.setHarbourSize(640, 360);
  }
});

test("a harbour that fills its window stays sharp when the page is zoomed, and when it comes to another screen", async () => {
  for (const [what, [ratio, ...page]] of [["zoomed by a quarter", [1.25, 1000, 560]], ["on another screen", [2, 1250, 700]]]) {
    const { window, visit, scene } = openHarbour();
    window.devicePixelRatio = 1;
    const view = await visit();
    view.resize(1250, 700);
    geometry(view.canvas, 1, "before");
    window.devicePixelRatio = ratio;
    view.resize(...page);
    const { w, h } = geometry(view.canvas, ratio, what);
    assert.ok(w >= page[0] && h >= page[1], `${what} it fills the window with ${w} by ${h}`);
    await view.close();
    scene.setHarbourSize(640, 360);
  }
});

test("a low picture beside the list still has every number in it, on displays of every kind", async () => {
  const { window, visit, scene } = openHarbour();
  const view = await visit();
  try {
    for (const ratio of [1, 1.25, 1.44, 1.5, 1.75, 2]) for (const [width, height] of [[300, 110], [300, 150], [620, 150], [300, 180], [1000, 200]]) {
      window.devicePixelRatio = ratio;
      view.resize(width, height);
      await view.settle();
      const what = `${width} by ${height}, ${ratio} pixels each`;
      const { x, y, scale } = geometry(view.canvas, ratio, what);
      for (const count of [1, 24, 30]) for (const { port, signs: [plate] } of sail(scene, town(count)).hits) {
        const [left, top] = [x + plate.x * scale, y + (plate.y - scene.SKY_TOP) * scale];
        assert.ok(left >= 0 && top >= 0 && left + plate.w * scale <= width && top + plate.h * scale <= height, `${port} of ${count} at ${left},${top} in ${what}`);
      }
    }
  } finally {
    await view.close();
    scene.setHarbourSize(640, 360);
  }
});

function checkBerths(scene, canvas, page, guests, what) {
  const places = scene.placeVessels([], new Map(), null, 397, guests);
  const signs = places.flatMap((berth) => [scene.plateAt(berth), scene.plankAt(berth)].filter(Boolean));
  for (const berth of places) {
    const { x, y, width: w, size, board } = berth;
    const area = board ? { ...board, x: x + board.x, y: y + board.y } : { x, y: y - 2, w, h: size.hull + 2 };
    assert.ok(inView(scene, canvas, page, area), `${what}, hull or board of ${berth.hit.port}`);
  }
  for (const [i, sign] of signs.entries()) {
    assert.ok(inView(scene, canvas, page, sign), `${what}, sign ${i}`);
    assert.ok(signs.slice(i + 1).every((b) => b.x >= sign.x + sign.w || sign.x >= b.x + b.w ||
      b.y >= sign.y + sign.h || sign.y >= b.y + b.h), `${what}, overlapping sign ${i}`);
  }
}

test("low wide windows keep hulls, plates and empty berth signs in view", async () => {
  const { window, visit, scene } = openHarbour();
  const view = await visit();
  try {
    for (const ratio of [1, 2]) for (const width of [800, 1281, 1400, 1920, 2560, 2561, 3440]) for (const height of [120, 133, 142, 160, 200]) {
      const page = [width, height];
      window.devicePixelRatio = ratio;
      view.resize(...page);
      await view.settle();
      for (const count of [1, 12, 24]) {
        const conns = town(count);
        const what = `${count} ports in ${width} by ${height} at ${ratio}`;
        assert.equal(platesInView(scene, view.canvas, page, conns).length, count, what);
        const expected = berths(count).map((port) => ({ ...port, start: { is: "coming" } }));
        for (const guests of [{ listenConns: conns }, { expected }, { listenConns: conns.slice(0, count / 2), expected: expected.slice(count / 2) }]) {
          checkBerths(scene, view.canvas, page, guests, what);
        }
      }
    }
    const page = [2561, 120];
    window.devicePixelRatio = 1;
    view.resize(...page);
    await view.settle();
    const crowd = town(48);
    sail(scene, crowd);
    assert.equal(platesInView(scene, view.canvas, page, crowd.slice(24)).length, 24, "after half the harbour leaves");
  } finally {
    await view.close();
    scene.setHarbourSize(640, 360);
  }
});

for (const ratio of [1, 1.25, 1.5, 2]) {
  test(`each step of the zoom shows something new and can be taken back, with ${ratio} screen pixels to a pixel of the page`, async () => {
    const { window, visit, scene } = openHarbour();
    window.devicePixelRatio = ratio;
    const view = await visit({ snapshot: { conns: town(24) } });
    try {
      for (const [width, height] of [[170, 500], [940, 720], [1920, 1000]]) {
        view.resize(width, height);
        await view.reset();
        const what = `${width} by ${height}`;
        const picture = () => geometry(view.canvas, ratio, what);
        const fit = picture();
        const steps = [fit];
        for (let i = 0; i < 16; i++) {
          await view.zoomIn();
          const next = picture();
          const last = steps.at(-1);
          if (last.scale === next.scale && last.columns === next.columns && last.rows === next.rows) {
            assert.deepEqual(next, last, what);
            await view.zoomIn();
            assert.deepEqual(picture(), last, what);
            break;
          }
          steps.push(next);
        }
        assert.ok(steps.length > 1 && steps.length < 17, what);
        for (const prior of steps.slice(0, -1).reverse()) {
          await view.zoomOut();
          assert.deepEqual(picture(), prior, what);
        }
        await view.zoomOut();
        const low = picture();
        await view.zoomOut();
        assert.deepEqual(picture(), low, what);
        if (low.scale !== fit.scale || low.columns !== fit.columns || low.rows !== fit.rows) {
          await view.zoomIn();
          assert.deepEqual(picture(), fit, what);
        }
        await view.reset();
      }
    } finally {
      await view.close();
      scene.setHarbourSize(640, 360);
    }
  });
}

test("nothing is painted between two pixels, in a window of any size, at any hour and in any weather", async () => {
  const { scene, clock, visit } = openHarbour();
  const conns = town(24);
  const containers = ["app", "db", "web"].map((id) => ({ id, name: id, image: id, status: "Up", state: "running", ports: [] }));
  const view = await visit({ docker: { containers, images: [{ id: "i", size_bytes: 1 }] }, expected: [missing(4000, "API", { start: { is: "coming" } })] });
  const between = new Map();
  try {
    let turn = 0;
    for (const [width, height] of [[170, 500], [300, 720], [643, 391], [1280, 720]]) {
      view.resize(width, height);
      for (const weather of ["clear", "rain", "storm", "fog"]) for (const hour of [3, 6, 12, 18, 20, 23]) {
        const [month, day] = [[6, 16], [10, 31], [12, 24], [12, 31], [2, 13]][turn++ % 5];
        clock.date = new Date(2026, month - 1, day, hour, 34);
        await view.update({
          snapshot: { conns: turn % 2 ? conns : conns.slice(0, 7) }, sceneSettings: { ...scene.defaultSceneSettings(), weather, networkGraph: true, heatMap: true },
          recentEvents: [{ action: turn % 2 ? "start" : "die", name: "web", id: `c${turn}` }]
        });
        for (let i = 0; i < 3; i++) for (const [, name, list] of view.frame(730).matchAll(/\.(fillRect|fillText|strokeRect|arc|ellipse|lineTo|stroke)\((.*)\)$/gm)) {
          const numbers = name === "fillText" ? list.split(",").slice(-2) : list.split(",");
          const isWhole = name.startsWith("fill") && numbers.every((side) => Number.isInteger(Number(side)));
          if (!isWhole && !between.has(name + numbers.length)) between.set(name + numbers.length, `${name}(${list}) at ${hour} in ${weather}, ${month}-${day}, ${width}`);
        }
      }
    }
  } finally {
    await view.close();
    scene.setHarbourSize(640, 360);
  }
  assert.deepEqual([...between.values()], []);
});

test("rain falls everywhere in a window of any size, and not in clumps", () => {
  const { scene } = openHarbour();
  const sky = scene.skyForTime("day");
  /** How far two drops are apart, also across an edge, where a drop comes in again */
  const apart = (a, b, size) => Math.min(Math.abs(a - b), size - Math.abs(a - b));
  try {
    for (const width of [170, 300, 440, 640, 780, 960]) for (const height of [360, 400, 540, 720, 1000]) {
      scene.setHarbourSize(width, height);
      for (const frame of [0, 1234]) {
        const drops = [];
        scene.drawWeather({ fillRect(x, y, w, h) { if (w === 1 && h === 3) drops.push([x, y]); } }, frame, "rain", sky, true);
        assert.equal(drops.length, Math.round(60 * width * height / (640 * 360)), `${width} by ${height}`);
        const nearest = Math.min(...drops.flatMap(([x, y], i) => drops.slice(i + 1).map(([u, v]) => Math.hypot(apart(x, u, width), apart(y, v, height)))));
        assert.ok(nearest > 20, `${nearest} between two drops in ${width} by ${height}`);
      }
    }
  } finally {
    scene.setHarbourSize(640, 360);
  }
});

test("the look of an old television covers the whole picture", async () => {
  const { scene, visit } = openHarbour();
  const { resize, type, frame } = await visit();
  type("ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a");
  for (const [width, height] of [[640, 360], [300, 720], [940, 280]]) {
    resize(width, height);
    const [, lines] = /= rgba\(0,0,0,0\.18\)\n([^]*?)canvas1\.fillStyle = rgba\(0,255,150/.exec(frame());
    const rows = [...lines.matchAll(/fillRect\(0,([-\d]+),/g)].map(([, y]) => Number(y));
    assert.deepEqual([rows[0], rows.length], [scene.SKY_TOP, Math.ceil(height / 2)], `${width} by ${height}`);
  }
  scene.setHarbourSize(640, 360);
});

test("a picture that somebody drags rests on whole pixels of the screen", async () => {
  for (const ratio of [1, 1.25, 1.5, 2]) {
    const { window, visit, scene } = openHarbour();
    window.devicePixelRatio = ratio;
    const view = await visit({ snapshot: { conns: town(24) } });
    try {
      view.resize(940, 720);
      await view.zoomIn();
      const what = `${ratio} pixels`;
      const before = geometry(view.canvas, ratio, what);
      await view.drag(401.1, 300.2, 372.37, 341.6);
      assert.notDeepEqual(geometry(view.canvas, ratio, what), before, what);
    } finally {
      await view.close();
      scene.setHarbourSize(640, 360);
    }
  }
});
