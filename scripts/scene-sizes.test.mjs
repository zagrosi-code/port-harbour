// The harbour in windows of every size, on displays of every kind: whole, sharp, and with every vessel in view.
import assert from "node:assert/strict";
import test from "node:test";
import { sail, town } from "./scene-fleet.mjs";
import { openHarbour } from "./scene-harness.mjs";

const widths = [170, 230, 300, 440, 640, 940, 1280, 1920];
const heights = [360, 500, 720, 1000, 1400];
const near = (a, b) => Math.abs(a - b) < 1e-7;

function geometry(canvas, ratio, what) {
  const [x, y, w, h] = ["left", "top", "width", "height"].map((key) => parseFloat(canvas.style[key]));
  const scale = w / canvas.width;
  const pixel = scale * ratio;
  assert.ok(pixel >= 1 && near(pixel, Math.round(pixel)) && near(h * ratio / canvas.height, pixel), `${what}, pixel ${pixel}`);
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
          if (i === 0) {
            assert.ok(Math.abs(next.x + next.w / 2 - width / 2) <= next.scale, what);
            assert.ok(Math.abs(next.y + next.h - height) <= next.scale, what);
          }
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
