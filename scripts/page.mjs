// The whole page of the webview, in the fake browser of the scene. A test says what the host says.
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { build } from "esbuild";
import { openHarbour } from "./scene-harness.mjs";

const { outputFiles } = await build({
  stdin: {
    contents: 'export { createElement } from "react"; export { createRoot } from "react-dom/client"; export { App } from "./App";',
    resolveDir: fileURLToPath(new URL("../webview-ui/src/", import.meta.url))
  },
  bundle: true, write: false, format: "cjs", loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }
});

/** Opens the page. `kept` is what VS Code keeps for it, and what the page writes there. */
export async function openPage(t, kept = {}) {
  const { document, window, clock } = openHarbour();
  const posted = [];
  const hearing = new Set();
  const { addEventListener, removeEventListener } = window;
  Object.assign(window, {
    addEventListener: (type, handle) => type === "message" ? hearing.add(handle) : addEventListener(type, handle),
    removeEventListener: (type, handle) => type === "message" ? hearing.delete(handle) : removeEventListener(type, handle),
    // For sounds that come by chance.
    setInterval: () => 0, clearInterval() {},
    acquireVsCodeApi: () => ({
      postMessage: (message) => posted.push(message), getState: () => kept, setState: (state) => Object.assign(kept, state)
    })
  });
  const { createElement: create } = document;
  const inOrder = () => [...everything(document.body)];
  Object.assign(document, {
    createElementNS: (_, name) => create(name),
    createTextNode: (text) => Object.assign(create("#text"), { nodeType: 3, nodeValue: text }),
    // Whatever happens on the page gets as far as its root.
    addEventListener: (type, handle, capture) => document.documentElement.addEventListener(type, handle, capture),
    removeEventListener() {},
    querySelectorAll: (selector) => inOrder().filter((element) => matches(element, selector))
  });
  const HTMLElement = document.body.constructor;
  Object.assign(HTMLElement.prototype, {
    querySelector(selector) { return [...everything(this)].find((element) => matches(element, selector)) ?? null; },
    closest(selector) {
      let element = this;
      while (element?.nodeType === 1 && !matches(element, selector)) element = element.parentNode;
      return element?.nodeType === 1 ? element : null;
    },
    compareDocumentPosition(other) { return inOrder().indexOf(other) > inOrder().indexOf(this) ? 4 : 2; },
    showModal() { this.open = true; }
  });
  Object.defineProperty(HTMLElement.prototype, "isConnected", { get() { return document.body.contains(this); } });
  const watching = new Set();
  class Observer {
    constructor(handle) { this.handle = handle; }
    observe() {}
    disconnect() { watching.delete(this); }
  }
  const module = { exports: {} };
  const browser = {
    module, window, document, HTMLElement, navigator: { userAgent: "" }, performance: { now: () => clock.now },
    Node: { DOCUMENT_POSITION_FOLLOWING: 4 }, ResizeObserver: Observer,
    MutationObserver: class extends Observer { observe() { watching.add(this); } },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {}
  };
  compileFunction(outputFiles[0].text, Object.keys(browser), { filename: "page.js" })(...Object.values(browser));
  const { App, createElement, createRoot } = module.exports;
  const container = create("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  t.after(() => root.unmount());
  const settle = async () => {
    for (let i = 0; i < 3; i++) await new Promise(setImmediate);
    for (const { handle } of watching) handle();
  };
  root.render(createElement(App));
  await settle();

  const all = (selector) => [...everything(container)].filter((element) => matches(element, selector));
  return {
    kept, posted, document, all,
    /** Several messages at once are drawn as one. */
    async say(...messages) {
      for (const data of messages) for (const handle of hearing) handle({ data });
      await settle();
    },
    /** Presses the button with this name, which takes the keyboard there. */
    async press(name) {
      const button = all("button").find((button) => [textOf(button), button.getAttribute("aria-label")].includes(name));
      button.focus();
      button.click();
      await settle();
    }
  };
}

function* everything(node) {
  yield node;
  for (const child of node.children) yield* everything(child);
}

/** Knows the names of elements, of classes and of attributes, and several of them with a comma between. */
function matches(element, selector) {
  const classes = (element.getAttribute("class") ?? "").split(" ");
  return selector.split(", ").some((one) => one.startsWith(".") ? classes.includes(one.slice(1))
    : one.startsWith("[") ? element.getAttribute(one.slice(1, -1)) !== null : element.nodeName === one.toUpperCase());
}

/** What an element says to whoever reads it. */
export function textOf(node) {
  return node.nodeType === 3 ? node.nodeValue : node.textContent ?? node.children.map(textOf).join("");
}
