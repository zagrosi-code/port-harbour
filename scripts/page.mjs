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
  Object.assign(document, {
    createElementNS: (_, name) => create(name),
    createTextNode: (text) => Object.assign(create("#text"), { nodeType: 3, nodeValue: text }),
    removeEventListener() {}, querySelectorAll: () => []
  });
  const HTMLElement = document.body.constructor;
  Object.assign(HTMLElement.prototype, {
    querySelector(selector) { return [...everything(this)].find((element) => matches(element, selector)) ?? null; },
    showModal() { this.open = true; }
  });
  class Observer { observe() {} disconnect() {} }
  const module = { exports: {} };
  const browser = {
    module, window, document, HTMLElement, navigator: { userAgent: "" }, performance: { now: () => clock.now },
    MutationObserver: Observer, ResizeObserver: Observer, requestAnimationFrame: () => 0, cancelAnimationFrame() {}
  };
  compileFunction(outputFiles[0].text, Object.keys(browser), { filename: "page.js" })(...Object.values(browser));
  const { App, createElement, createRoot } = module.exports;
  const container = create("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  t.after(() => root.unmount());
  const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(setImmediate); };
  root.render(createElement(App));
  await settle();

  const all = (selector) => [...everything(container)].filter((element) => matches(element, selector));
  return {
    kept, posted, document, all,
    async say(message) {
      for (const handle of hearing) handle({ data: message });
      await settle();
    },
    /** Presses the button with this name. */
    async press(name) {
      all("button").find((button) => [textOf(button), button.getAttribute("aria-label")].includes(name)).click();
      await settle();
    }
  };
}

function* everything(node) {
  yield node;
  for (const child of node.children) yield* everything(child);
}

/** Knows the names of elements and of classes, and several of them with a comma between. */
function matches(element, selector) {
  const classes = (element.getAttribute("class") ?? "").split(" ");
  return selector.split(", ").some((one) => one.startsWith(".") ? classes.includes(one.slice(1)) : element.nodeName === one.toUpperCase());
}

/** What an element says to whoever reads it. */
export function textOf(node) {
  return node.nodeType === 3 ? node.nodeValue : node.textContent ?? node.children.map(textOf).join("");
}
