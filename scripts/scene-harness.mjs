// Runs the webview's harbour outside a browser: a clock that only tests move, a
// page just big enough for React, and canvases that write down everything done to them.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { build } from "esbuild";

const source = new URL("../webview-ui/src/", import.meta.url);

// What draws the vessels, and what is drawn around them. Its calls are kept apart from the scenery's.
const vesselParts = {
  boats: ["drawBoats"],
  hud: ["drawMiniMap"],
  screen: ["drawSpotlight"],
  tooltips: ["drawTooltip"],
  traffic: ["drawNetworkGraph", "drawSparklines"]
};
const keepVesselsApart = {
  name: "keep vessels apart",
  setup({ onResolve, onLoad }) {
    onResolve({ filter: new RegExp(`/(${Object.keys(vesselParts).join("|")})(\\.ts)?$`) }, ({ path, namespace }) =>
      namespace === "vessels" ? undefined : { path: basename(path, ".ts"), namespace: "vessels" });
    onLoad({ filter: /./, namespace: "vessels" }, ({ path }) => ({
      resolveDir: fileURLToPath(source),
      contents: [
        `import * as part from "./harbor/${path}.ts";`,
        `export * from "./harbor/${path}.ts";`,
        ...vesselParts[path].map((name) => `export const ${name} = (...given) => window.asVessels(() => part.${name}(...given));`)
      ].join("\n")
    }));
  }
};

const { outputFiles } = await build({
  stdin: {
    contents: [
      `export { createElement, Fragment } from "react";`,
      `export { createRoot } from "react-dom/client";`,
      `export { audio } from "./audio";`,
      `export { Harbor } from "./Harbor";`,
      `export { connKey, defaultSceneSettings } from "./types";`,
      // By folder, so a function can move between scene modules without touching the tests.
      ...readdirSync(new URL("harbor/", source)).map((file) => `export * from "./harbor/${file}";`)
    ].join("\n"),
    resolveDir: fileURLToPath(source)
  },
  bundle: true, write: false, format: "cjs", plugins: [keepVesselsApart],
  define: { "process.env.NODE_ENV": '"production"' }
});

export const listener = (port, process, extra) => ({
  port, process, pid: port, proto: "TCP", state: "LISTEN", user: "dev", service: "",
  local: `127.0.0.1:${port}`, remote: "*:*", ipv6: false, ...extra
});

// Three decimals, because engines may disagree about the last bits of a sine.
function show(value) {
  if (typeof value === "number") return String(Math.round(value * 1000) / 1000 + 0);
  return String(value?.name ?? value);
}

/** A recording as one line that fits a snapshot. */
export function fingerprint(name, lines) {
  const text = lines.join("\n");
  // To see what changed, run with SCENE_DUMP=<folder> before and after, then diff.
  if (process.env.SCENE_DUMP) {
    mkdirSync(process.env.SCENE_DUMP, { recursive: true });
    writeFileSync(join(process.env.SCENE_DUMP, `${name}.txt`), text);
  }
  return `${lines.length} lines, ${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
}

/** Loads the webview afresh. Nothing happens in it until a test makes it happen. */
export function openHarbour({ reducedMotion = false, random = () => 0.5 } = {}) {
  const clock = { date: new Date(2026, 5, 16, 12, 34), now: 1_000_000 };
  const page = { width: 640, height: 360 };
  const frames = new Map();
  const keyHandlers = new Set();
  const resizeHandlers = new Set();
  let canvases = 0;
  let requests = 0;
  let calls = [];
  let part = "scenery";

  class Element {
    nodeType = 1;
    ownerDocument = document;
    style = {};
    children = [];
    handlers = [];
    constructor(name) { this.nodeName = name.toUpperCase(); }
    appendChild(child) { this.children.push(child); }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    setAttribute() {}
    addEventListener(type, handle, capture) { this.handlers.push({ type, handle, capture: capture === true }); }
    // Only a canvas is given a size. Everything else fills the page.
    get clientWidth() { return parseFloat(this.style.width) || page.width; }
    get clientHeight() { return parseFloat(this.style.height) || page.height; }
    getBoundingClientRect() {
      const { left, top } = this.style;
      return { left: parseFloat(left), top: parseFloat(top), width: this.clientWidth, height: this.clientHeight };
    }
  }

  function createCanvas() {
    const canvas = new Element("canvas");
    canvas.name = `canvas${++canvases}`;
    const record = (text) => { calls.push({ part, text: `${canvas.name}.${text}` }); };
    const size = { width: 300, height: 150 };
    for (const side of ["width", "height"]) {
      Object.defineProperty(canvas, side, {
        get: () => size[side],
        set(value) { size[side] = value; record(`${side} = ${show(value)}`); }
      });
    }
    const state = { canvas };
    const context = new Proxy(state, {
      set(_, key, value) {
        state[key] = value;
        record(`${key} = ${show(value)}`);
        return true;
      },
      get: (_, key) => key in state ? state[key] : (...args) => {
        record(`${key}(${args.map(show)})`);
        if (key === "measureText") return { width: args[0].length * 3 };
        if (key.endsWith("Gradient")) return { name: key, addColorStop: (...stop) => record(`addColorStop(${stop.map(show)})`) };
      }
    });
    canvas.getContext = () => context;
    return canvas;
  }

  const document = {
    nodeType: 9, hidden: false, addEventListener() {},
    createElement: (name) => name === "canvas" ? createCanvas() : new Element(name)
  };
  const window = {
    document, HTMLIFrameElement: class {},
    addEventListener: (type, handle) => type === "keydown" && keyHandlers.add(handle),
    removeEventListener: (_, handle) => keyHandlers.delete(handle),
    asVessels(draw) {
      part = "vessels";
      try {
        return draw();
      } finally {
        part = "scenery";
      }
    }
  };
  document.defaultView = window;
  document.body = new Element("body");

  const module = { exports: {} };
  const browser = {
    module, window, document, navigator: { userAgent: "" },
    performance: { now: () => clock.now },
    Date: class extends Date { constructor() { super(clock.date); } },
    Math: Object.assign(Object.create(Math), { random }),
    matchMedia: () => ({ matches: reducedMotion }),
    requestAnimationFrame: (draw) => { frames.set(++requests, draw); return requests; },
    cancelAnimationFrame: (request) => frames.delete(request),
    ResizeObserver: class {
      constructor(handle) { this.handle = handle; }
      observe() { resizeHandlers.add(this.handle); }
      disconnect() { resizeHandlers.delete(this.handle); }
    }
  };
  compileFunction(outputFiles[0].text, Object.keys(browser), { filename: "harbour.js" })(...Object.values(browser));
  const { createElement, createRoot, Fragment, Harbor, useDiscoveries, ...scene } = module.exports;

  /** Puts the harbour on the page and returns what a person can do to it. */
  async function visit(given) {
    let props = {
      snapshot: null, docker: null, recentEvents: [], selection: { key: null }, onSelect() {},
      sceneSettings: scene.defaultSceneSettings(), musicOn: false, jukeboxSeen: true, onToggleJukebox() {}
    };
    let discoveries;
    const Discoveries = () => {
      discoveries = useDiscoveries();
      return null;
    };
    const container = new Element("div");
    const root = createRoot(container);
    // React renders in one macrotask and runs effects in the next.
    const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(setImmediate); };
    const update = ({ selectedKey, ...next } = {}) => {
      props = { ...props, ...next, ...(selectedKey !== undefined && { selection: { key: selectedKey } }) };
      root.render(createElement(Fragment, null, createElement(Harbor, props), createElement(Discoveries)));
      return settle();
    };
    await update(given);
    const [wrapper] = container.children;
    const [canvas, { children: [minus, reset, plus] }] = wrapper.children;

    let buttons = 0;
    const fire = (type, target, clientX, clientY, button = 0) => {
      const event = { type, target, clientX, clientY, button, buttons };
      for (const capture of [true, false]) {
        for (const handler of container.handlers) {
          if (handler.type === type && handler.capture === capture) handler.handle(event);
        }
      }
      return settle();
    };
    const press = (x, y, button = 0) => {
      buttons = button === 0 ? 1 : 2;
      return fire("mousedown", canvas, x, y, button);
    };
    const move = (x, y) => fire("mousemove", canvas, x, y);
    const release = async (x, y) => {
      buttons = 0;
      await fire("mouseup", canvas, x, y);
      await fire("click", canvas, x, y);
    };
    return {
      canvas, update, press, move, release,
      /** Lets go of the button where the harbour cannot see it. */
      releaseElsewhere() { buttons = 0; },
      async discoveries() {
        await settle();
        return [...discoveries];
      },
      async click(x, y) {
        await press(x, y);
        await release(x, y);
      },
      async drag(x, y, toX, toY) {
        await press(x, y);
        await move(toX, toY);
        await release(toX, toY);
      },
      /** Lets the display ask for its next picture, and returns the calls that drew it. */
      frame(ms = 40) {
        clock.now += ms;
        const before = calls.length;
        const due = [...frames.values()];
        frames.clear();
        for (const draw of due) draw(clock.now);
        assert.ok(frames.size <= 1, "a view asks for one picture at a time");
        return calls.slice(before).map(({ text }) => text).join("\n");
      },
      leave: () => fire("mouseout", canvas),
      /** Goes off the page from the space beside a narrow picture. */
      leaveMargin: () => fire("mouseout", wrapper),
      zoomOut: () => fire("click", minus),
      reset: () => fire("click", reset),
      zoomIn: () => fire("click", plus),
      type(...keys) { for (const key of keys) for (const handle of keyHandlers) handle({ key }); },
      resize(width, height) {
        Object.assign(page, { width, height });
        for (const handle of resizeHandlers) handle();
      },
      /** Takes the harbour off the page and says how many callbacks it left behind. */
      async close() {
        root.unmount();
        await settle();
        return frames.size + keyHandlers.size + resizeHandlers.size;
      }
    };
  }

  /** Where a piece of scenery can be pointed at, after a frame has been drawn. */
  function find(key) {
    for (let y = 0; y < 360; y++) {
      for (let x = 0; x < 640; x++) {
        if (scene.hitAt([], x, y).scenic?.key === key) return [x, y];
      }
    }
  }

  return {
    scene, clock, document, window, createCanvas, visit, find,
    /** The calls that a part of the scene has made on every canvas since this was last asked. */
    takeCalls(wanted) {
      const taken = [];
      let scenery = 0;
      let last;
      for (const { part, text } of calls) {
        // Vessels are drawn at a certain point, over some of the scenery and under the rest.
        if (part === "vessels" && last !== part && wanted === part) taken.push(`over ${scenery} calls of the scenery:`);
        if (part === "scenery") scenery++;
        if (part === wanted) taken.push(text);
        last = part;
      }
      calls = [];
      return taken;
    }
  };
}
