// A harbour that is asked to stand still. Nothing in it moves by itself, and what happens shows all the same.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";
import { files, source } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const MINUTE = 60_000;

/** Whoever can ask for it, and how. */
const WISHES = {
  "the system": ({ reduceMotion }, asked) => reduceMotion(asked),
  "VS Code": ({ dress }, asked) => dress(asked ? "vscode-dark vscode-reduce-motion" : "vscode-dark"),
  "Port Harbour's own setting": ({ settings }, asked) => settings({ paused: asked })
};

const conns = [
  listener(3000, "node", { clients: 2, framework: "Vite" }), listener(9000, "ssh", { clients: 3, forward: { kind: "ssh" } }),
  listener(5432, "postgres", { clients: 0 }), listener(80, "nginx", { clients: 12 }), listener(8080, "java"),
  listener(6379, "redis"), listener(4000, "app"), listener(4001, "app")
];
const container = (i) => ({ id: `c${i}`, name: `web-${i}`, image: "nginx:1", state: "running", status: "Up 2 hours", ports: [] });
const docker = { containers: [0, 1, 2, 3].map(container), images: [{ id: "i", size_bytes: 1 }] };
const start = { action: "start", name: "web", id: "c1" };
const die = { action: "die", name: "db", id: "c2" };

/** Opens a busy harbour that stands still, unless told otherwise. */
async function open({ still = WISHES["the system"], ...given } = {}) {
  const harbour = openHarbour();
  const view = await harbour.visit({ snapshot: { conns }, docker, ...given });
  const { scene } = harbour;
  const all = {
    ...harbour, ...view,
    settings: (settings) => view.update({ sceneSettings: { ...scene.defaultSceneSettings(), networkGraph: true, heatMap: true, ...settings } }),
    /** The picture after so many milliseconds, which also pass on the wall clock. */
    async after(ms) {
      harbour.clock.date = new Date(harbour.clock.date.getTime() + ms);
      const picture = view.frame(ms);
      await view.settle();
      return picture;
    }
  };
  await all.settings({});
  await all.after(40);
  await still(all, true);
  await view.settle();
  // The first picture may paint the layers behind it.
  await all.after(40);
  return all;
}

for (const [who, still] of Object.entries(WISHES)) {
  test(`two pictures taken a minute apart are the same when ${who} asks for less motion`, async () => {
    const harbour = await open({ still, recentEvents: [start] });
    const { after, settings, clock, settle } = harbour;
    for (const weather of ["clear", "rain", "storm", "fog"]) {
      await settings({ weather, paused: still === WISHES["Port Harbour's own setting"] });
      for (let hour = 0; hour < 24; hour++) {
        clock.date = new Date(2026, 11, 31, hour, 57);
        await after(6 * MINUTE);
        clock.date = new Date(2026, 11, 31, hour, 57);
        await after(6 * MINUTE);
        const one = await after(40);
        assert.notEqual(one, "");
        assert.equal(await after(MINUTE), one, `${weather} at ${hour}:58`);
      }
    }

    await still(harbour, false);
    await settle();
    await after(40);
    assert.notEqual(await after(40), await after(40), "and it goes on without a reload");
  });
}

test("the light changes on the hour, in one step", async () => {
  const { after, clock } = await open();
  const at = async (hour, minute) => {
    clock.date = new Date(2026, 5, 16, hour, minute);
    await after(40);
    return after(40);
  };
  const lights = [];
  for (let minute = 0; minute < 24 * 60; minute += 7) {
    const picture = await at(Math.floor(minute / 60), minute % 60);
    if (picture !== lights.at(-1)?.picture) lights.push({ minute, picture });
  }
  // Night, dawn, day, golden hour, dusk and night, and a visitor at three.
  assert.deepEqual(lights.map(({ minute }) => Math.floor(minute / 60)), [0, 3, 4, 5, 7, 17, 19, 21]);
});

/** How a picture changes while time goes by: when it does, in milliseconds. */
async function changes({ after }, ms, step = 100) {
  const found = [];
  let last = await after(40);
  for (let passed = step; passed <= ms; passed += step) {
    const picture = await after(step);
    if (picture !== last) found.push(passed);
    last = picture;
  }
  return found;
}

test("a Docker event shows in one place, for as long as ever", async () => {
  for (const [event, hull] of [[start, "#4b91ad"], [die, "#5a4a5e"]]) {
    const harbour = await open();
    const quiet = await harbour.after(40);
    await harbour.update({ recentEvents: [event] });
    const picture = await harbour.after(40);
    assert.match(picture, new RegExp(`= ${hull}`), "its ship is there at once");
    assert.doesNotMatch(picture, /#ff8c28\n[^\n]*arc/, "nothing explodes");
    assert.deepEqual(await changes(harbour, 9000), [5500], "the ship goes");
    await harbour.update({ recentEvents: [] });
    await harbour.update({ sceneSettings: { ...harbour.scene.defaultSceneSettings(), networkGraph: true, heatMap: true } });
    assert.equal(await harbour.after(40), quiet);
  }
});

test("a new process has a crane that does not swing", async () => {
  const harbour = await open();
  await harbour.update({ snapshot: { conns: [...conns, listener(7000, "newcomer")] } });
  assert.match(await harbour.after(40), /fillText\(NEW/);
  assert.deepEqual(await changes(harbour, 12_000), [8000]);
});

test("the harbour master's errand is a row of pictures", async () => {
  const harbour = await open();
  const before = await harbour.after(40);
  await harbour.click(...harbour.find("princess"));
  const scenes = await changes(harbour, 24_000);
  assert.ok(scenes.length >= 5 && scenes.length <= 10, `${scenes.length} scenes`);
  assert.ok(scenes.every((at, i) => !i || at - scenes[i - 1] >= 400), `none passes in a flash: ${scenes}`);
  assert.equal(await harbour.after(40), before, "he ends where he began");
});

test("a port's history grows only when its clients come or go", async () => {
  const harbour = await open();
  const quiet = await harbour.after(40);
  for (let i = 0; i < 40; i++) await harbour.update({ snapshot: { conns: conns.map((conn) => ({ ...conn })) } });
  assert.equal(await harbour.after(40), quiet);
  const busier = conns.map((conn, i) => i ? conn : { ...conn, clients: 5 });
  await harbour.update({ snapshot: { conns: busier } });
  const busy = await harbour.after(40);
  assert.notEqual(busy, quiet);
  for (let i = 0; i < 40; i++) await harbour.update({ snapshot: { conns: busier.map((conn) => ({ ...conn })) } });
  assert.equal(await harbour.after(40), busy);
});

test("a vessel that arrives is at its berth in the next picture", async () => {
  const { update, after } = await open();
  const before = await after(40);
  await update({ snapshot: { conns: [...conns, listener(7777, "node")] } });
  await after(40);
  const picture = await after(40);
  // The figures of its plate are there, one stroke below the other.
  const figures = (text) => text.split("\n").filter((call) => /fillRect\(\d+,\d+,\d,1\)/.test(call)).length;
  assert.ok(figures(picture) > figures(before));
  assert.equal(await after(MINUTE), picture);
});

test("a harbour that opens with less motion has every sight that can be discovered, however wide it is", async () => {
  const about = readFileSync(new URL("../webview-ui/src/inspector/AboutTab.tsx", import.meta.url), "utf8");
  const eggs = [...about.matchAll(/\{ key: "(\w+)", label:/g)].map(([, key]) => key);
  assert.ok(eggs.length > 15);
  const { scene, clock, visit } = openHarbour({ reducedMotion: true });
  const { frame, settle, resize } = await visit({ snapshot: { conns } });
  /** Whether the mouse finds it somewhere in the picture, and nothing hides it */
  const isInView = ({ key, x, y, w, h }) => {
    for (let row = Math.max(scene.SKY_TOP, Math.ceil(y)); row <= Math.min(scene.PIXEL_H - 1, y + h); row++) {
      for (let column = Math.max(0, Math.ceil(x)); column <= Math.min(scene.PIXEL_W - 1, x + w); column++) {
        if (scene.hitAt([], column, row).scenic?.key === key) return true;
      }
    }
    return false;
  };
  for (const width of [170, 230, 300, 440, 640, 940, 1280]) {
    resize(width, 500);
    await settle();
    const there = new Set();
    // The mermaid comes at the golden hour, a visitor at three, and the owl by night.
    for (const hour of [12, 18, 3]) {
      clock.date = new Date(2026, 5, 16, hour, 34);
      frame();
      await settle();
      const first = frame();
      assert.equal(frame(MINUTE), first);
      assert.doesNotMatch(first, /NaN/);
      for (const hit of scene.allScenicHits()) if (isInView(hit)) there.add(hit.key);
    }
    assert.deepEqual([...eggs, "submarine"].filter((egg) => !there.has(egg)), [], `${width} wide`);
  }
});

test("the inspector does not slide, and the settings say who asks", (t) => {
  t.after(() => { delete globalThis.matchMedia; });
  const { mock } = t.mock.method(console, "error", () => {});
  const draw = (matches) => {
    globalThis.matchMedia = () => ({ matches });
    const { App, SettingsTab, defaultSceneSettings, createElement, renderToStaticMarkup } = loadWebview(`
      export { App } from "./App";
      export { SettingsTab } from "./inspector/SettingsTab";
      export { defaultSceneSettings } from "./types";
    `);
    return {
      page: renderToStaticMarkup(createElement(App)),
      settings: renderToStaticMarkup(createElement(SettingsTab, { sceneSettings: defaultSceneSettings(), audioSettings: { master: 0.5 } }))
    };
  };
  const [usual, still] = [draw(false), draw(true)];
  const motion = /\b(?:transition|animation)(?:-[\w-]+)?\s*:/i;
  for (const file of files.filter((file) => file.endsWith(".css"))) assert.doesNotMatch(source(file), motion, file);
  for (const { page, settings } of [usual, still]) {
    assert.doesNotMatch(page, motion);
    assert.doesNotMatch(settings, motion);
  }
  assert.doesNotMatch(usual.settings, /asks for less motion/);
  assert.match(still.settings, /your system or VS Code asks for less motion/);
  assert.match(still.settings, /<button class="toggle" aria-pressed="false"><span>Pause world</, "which is another wish than the setting");
  assert.ok(mock.calls.every(({ arguments: [words] }) => words.includes("useLayoutEffect")), "markup has no layout, and React has no other complaint");
});
