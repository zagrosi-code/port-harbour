// Runs the webview's harbour outside a browser: a clock that only tests move, a
// page just big enough for React, and canvases that write down everything done to them.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { build } from "esbuild";
import { usual } from "./theme.mjs";
import "./scene-colors.mjs";

const source = new URL("../webview-ui/src/", import.meta.url);

// What draws the vessels, and what is drawn around them. Its calls are kept apart from the scenery's.
const vesselParts = {
  boats: ["drawBoats"],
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
        ...vesselParts[path].map((name) => `export const ${name} = (...given) => window.asVessels(() => { ${name === "drawTooltip" ? "given[0].scale?.(1, 1);" : ""} return part.${name}(...given); });`),
        ...(path === "tooltips" ? WRITERS.tooltips : []).map((name) => `export const ${name} = (...given) => { given[0].scale?.(1, 1); return part.${name}(...given); };`)
      ].join("\n")
    }));
  }
};

// Words that are painted pixel by pixel are written down as well, and so is where a tooltip begins.
const WRITERS = { pixelText: ["drawText", "drawPixelText"], tooltips: ["drawScenicTooltip", "drawSightTooltip"] };
const keepWords = {
  name: "keep words",
  setup({ onResolve, onLoad }) {
    onResolve({ filter: /\/pixelText(\.ts)?$/ }, ({ namespace }) => namespace === "words" ? undefined : { path: "pixelText", namespace: "words" });
    onLoad({ filter: /./, namespace: "words" }, ({ path }) => ({
      resolveDir: fileURLToPath(source),
      contents: [
        `import * as part from "./harbor/${path}.ts";`,
        `export * from "./harbor/${path}.ts";`,
        ...WRITERS[path].map((name) => `export const ${name} = (ctx, text, x, y, ...rest) => { ctx.fillText?.(text, Math.round(x), Math.round(y)); part.${name}(ctx, text, x, y, ...rest); };`)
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
      ...readdirSync(new URL("harbor/", source)).filter((file) => !file.endsWith(".css")).map((file) => `export * from "./harbor/${file}";`)
    ].join("\n"),
    resolveDir: fileURLToPath(source)
  },
  bundle: true, write: false, format: "cjs", plugins: [keepWords, keepVesselsApart],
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

/**
 * Loads the webview afresh. Nothing happens in it until a test makes it happen. `isSafari` stands for a browser that cannot tell
 * when a page moves to a screen with other pixels, and refuses to be asked. A picture is thousands of calls and some tests ask
 * for hundreds of pictures, so only the calls of the last one are kept, unless `keepsCalls`.
 */
export function openHarbour({ reducedMotion = false, random = () => 0.5, isSafari = false, keepsCalls = false } = {}) {
  const clock = { date: new Date(2026, 5, 16, 12, 34), now: 1_000_000 };
  const page = { width: 640, height: 360, focused: true, colors: {} };
  const frames = new Map();
  const keyHandlers = new Set();
  const focusHandlers = new Set();
  const sizeObservers = new Set();
  const motionHandlers = new Set();
  const themeHandlers = new Set();
  let canvases = 0;
  let requests = 0;
  let calls = [];
  let part = "scenery";

  class Element {
    nodeType = 1;
    ownerDocument = document;
    parentNode = null;
    className = "";
    style = {};
    attributes = new Map();
    children = [];
    handlers = [];
    constructor(name) { this.nodeName = name.toUpperCase(); }
    appendChild(child) { this.insertBefore(child); }
    insertBefore(child, next) {
      child.parentNode?.removeChild(child);
      child.parentNode = this;
      this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
    }
    removeChild(child) {
      this.children.splice(this.children.indexOf(child), 1);
      child.parentNode = null;
      // The keyboard does not stay with what has left the page.
      if (child.contains(document.activeElement)) document.activeElement = document.body;
    }
    contains(node) {
      while (node && node !== this) node = node.parentNode;
      return Boolean(node);
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    removeAttribute(name) { this.attributes.delete(name); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    get classList() { return { contains: (name) => this.className.split(" ").includes(name) }; }
    addEventListener(type, handle, capture) { this.handlers.push({ type, handle, capture: capture === true }); }
    click() { dispatch("click", this); }
    focus() {
      const before = document.activeElement;
      if (before === this) return;
      const nobody = document.body;
      document.activeElement = nobody;
      if (before !== nobody) dispatch("focusout", before, { relatedTarget: this === nobody ? null : this });
      document.activeElement = this;
      if (this !== nobody) dispatch("focusin", this, { relatedTarget: before === nobody ? null : before });
    }
    // Only a canvas is given a size. Everything else fills the page.
    get clientWidth() { return parseFloat(this.style.width) || page.width; }
    get clientHeight() { return parseFloat(this.style.height) || page.height; }
    getBoundingClientRect() {
      const { left, top } = this.style;
      return { left: parseFloat(left), top: parseFloat(top), width: this.clientWidth, height: this.clientHeight };
    }
  }

  /** Sends an event down to its target and up again. */
  function dispatch(type, target, detail) {
    const event = { type, target, defaultPrevented: false, preventDefault() { event.defaultPrevented = true; }, ...detail };
    const path = [];
    for (let node = target; node; node = node.parentNode) path.push(node);
    for (const [capture, nodes] of [[true, path.toReversed()], [false, path]]) {
      for (const node of nodes) {
        for (const handler of node.handlers) if (handler.type === type && handler.capture === capture) handler.handle(event);
      }
    }
    return event;
  }

  /** The calls that something makes on every canvas */
  function drawnBy(work) {
    const before = calls.length;
    work();
    const drawn = calls.slice(before);
    if (!keepsCalls) calls = drawn;
    return drawn.map(({ text }) => text).join("\n");
  }

  /** Everything on the page, in its order. */
  function* everything(node = document.body) {
    yield node;
    for (const child of node.children) yield* everything(child);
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
        if (key === "getImageData") return { data: new Uint8ClampedArray(args[2] * args[3] * 4) };
        if (key.endsWith("Gradient")) return { name: key, addColorStop: (...stop) => record(`addColorStop(${stop.map(show)})`) };
      }
    });
    canvas.getContext = () => context;
    return canvas;
  }

  const document = {
    nodeType: 9, hidden: false, addEventListener() {},
    createElement: (name) => name === "canvas" ? createCanvas() : new Element(name),
    createElementNS: (_, name) => new Element(name),
    hasFocus: () => page.focused,
    /** Knows only selectors that name an attribute. */
    querySelector: (selector) => everything().find((element) => element.attributes.has(selector.slice(1, -1))) ?? null
  };
  const window = {
    document, HTMLIFrameElement: class {},
    addEventListener: (type, handle) => ({ keydown: keyHandlers, focus: focusHandlers })[type]?.add(handle),
    removeEventListener: (type, handle) => ({ keydown: keyHandlers, focus: focusHandlers })[type]?.delete(handle),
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
  document.documentElement = new Element("html");
  document.body = document.activeElement = new Element("body");
  document.documentElement.appendChild(document.body);

  const module = { exports: {} };
  const browser = {
    module, window, document, navigator: { userAgent: "" },
    performance: { now: () => clock.now },
    Date: class extends Date { constructor() { super(clock.date); } },
    Math: Object.assign(Object.create(Math), { random }),
    matchMedia: () => ({
      get matches() { return reducedMotion; },
      addEventListener: (_, handle) => motionHandlers.add(handle),
      removeEventListener: (_, handle) => motionHandlers.delete(handle)
    }),
    getComputedStyle: () => ({ getPropertyValue: (name) => page.colors[name] ?? usual[name] ?? "" }),
    MutationObserver: class {
      constructor(handle) { this.handle = handle; }
      observe() { themeHandlers.add(this.handle); }
      disconnect() { themeHandlers.delete(this.handle); }
    },
    requestAnimationFrame: (draw) => { frames.set(++requests, draw); return requests; },
    cancelAnimationFrame: (request) => frames.delete(request),
    // Of an element it watches the box that it was asked for last, and says nothing as long as that keeps its size.
    ResizeObserver: class {
      constructor(handle) { this.handle = handle; }
      observe(target, { box } = {}) {
        const countsScreen = box === "device-pixel-content-box";
        if (isSafari && countsScreen) throw new TypeError(`Type error: ${box}`);
        let told;
        this.look = () => {
          const size = [target.clientWidth, target.clientHeight].map((side) => Math.round(side * (countsScreen && window.devicePixelRatio || 1))).join();
          if (size === told) return;
          told = size;
          this.handle();
        };
        sizeObservers.add(this);
      }
      disconnect() { sizeObservers.delete(this); }
    }
  };
  compileFunction(outputFiles[0].text, Object.keys(browser), { filename: "harbour.js" })(...Object.values(browser));
  // As it is, and not a copy, because the size of the harbour changes with the page.
  const scene = module.exports;
  const { createElement, createRoot, Fragment, Harbor, useDiscoveries } = scene;

  /** Puts the harbour on the page and returns what a person can do to it. */
  async function visit(given) {
    let props = {
      snapshot: null, docker: null, expected: [], recentEvents: [], selection: { key: null }, onSelect() {},
      sceneSettings: scene.defaultSceneSettings(), musicOn: false, jukeboxSeen: true, onToggleJukebox() {}
    };
    let discoveries;
    const Discoveries = () => {
      discoveries = useDiscoveries();
      return null;
    };
    const container = new Element("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    // React renders in one macrotask and runs effects in the next.
    const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(setImmediate); };
    const update = ({ selectedKey, ...next } = {}) => {
      props = { ...props, ...next, ...(selectedKey !== undefined && { selection: { key: selectedKey } }) };
      root.render(createElement(Fragment, null,
        // After the harbour comes the inspector, with a control of its own.
        createElement(Harbor, props), createElement("button", { "data-anchor": true }), createElement(Discoveries)));
      return settle();
    };
    await update(given);
    const [wrapper, inspector] = container.children;
    const [canvas, { children: [minus, reset, plus] }] = wrapper.children;

    let buttons = 0;
    const fire = (type, target, clientX, clientY, button = 0) => {
      dispatch(type, target, { clientX, clientY, button, buttons });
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
      canvas, wrapper, inspector, settle, update, press, move, release,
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
        const due = [...frames.values()];
        frames.clear();
        const picture = drawnBy(() => { for (const draw of due) draw(clock.now); });
        assert.ok(frames.size <= 1, "a view asks for one picture at a time");
        return picture;
      },
      leave: () => fire("mouseout", canvas),
      zoomOut: () => fire("click", minus),
      reset: () => fire("click", reset),
      zoomIn: () => fire("click", plus),
      type(...keys) { for (const key of keys) for (const handle of keyHandlers) handle({ key }); },
      /** Presses a key where the keyboard is. Says whether the harbour has dealt with it. */
      async key(key, held = {}) {
        const event = dispatch("keydown", document.activeElement, { key, ...held });
        for (const handle of keyHandlers) handle(event);
        await settle();
        return event.defaultPrevented;
      },
      /** Gives the page another size, and returns the calls that drew it before the browser shows it. */
      resize(width, height) {
        Object.assign(page, { width, height });
        return drawnBy(() => { for (const observer of sizeObservers) observer.look(); });
      },
      /** Takes the harbour off the page and says how many callbacks it left behind. */
      async close() {
        root.unmount();
        await settle();
        document.body.removeChild(container);
        return [frames, keyHandlers, focusHandlers, sizeObservers, motionHandlers, themeHandlers]
          .reduce((sum, { size }) => sum + size, 0);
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
    /** Every element with this role, in the order of the page. */
    withRole: (role) => [...everything()].filter((element) => element.getAttribute("role") === role),
    /** The system asks for less motion, or no longer. */
    reduceMotion(asked) {
      reducedMotion = asked;
      for (const handle of motionHandlers) handle();
    },
    /** VS Code changes its theme: the classes of the page's body, and its colours as custom properties. */
    dress(classes, colors = {}) {
      document.body.className = classes;
      page.colors = colors;
      for (const handle of themeHandlers) handle();
    },
    /** The keyboard goes to the editor. VS Code leaves nothing focused on a page that loses it. */
    leavePage() {
      page.focused = false;
      document.body.focus();
    },
    returnToPage() {
      page.focused = true;
      for (const handle of focusHandlers) handle({ type: "focus", target: window });
    },
    /** The calls that a part of the scene has made on every canvas in the last picture and after it, or since this was last asked. */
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
