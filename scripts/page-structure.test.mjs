// The page as somebody meets it who goes from heading to heading, or scrolls without a mouse.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listenerAt } from "./extension-host.mjs";
import { contrast } from "./scene-paper.mjs";
import { loadWebview } from "./webview.mjs";

const { App, HelpDialog, SocketsTab, TabPanel, createElement, find, renderToStaticMarkup } = loadWebview(`
  export { App } from "./App";
  export { HelpDialog } from "./HelpDialog";
  export { SocketsTab } from "./inspector/SocketsTab";
  export { TabPanel } from "./Sidebar";
`);
const source = (file) => readFileSync(new URL(`../webview-ui/src/${file}`, import.meta.url), "utf8");
const css = source("controls.css");
const headingsOf = (component, props) =>
  [...renderToStaticMarkup(createElement(component, props)).matchAll(/<h(\d)[^>]*>(.*?)<\/h\d>/g)]
    .map(([, level, words]) => [Number(level), words.replace(/<[^>]*>/g, "")]);

test("the page has one heading of the first level, and below it none is skipped", (t) => {
  // React complains that effects do not run here.
  t.mock.method(console, "error", () => {});
  let sidebarOpen = true;
  globalThis.window.acquireVsCodeApi = () => ({ postMessage() {}, setState() {}, getState: () => ({ sidebarOpen, hasSeenTutorial: true }) });
  assert.deepEqual(headingsOf(App), [[1, "Port Harbour"], [2, "SOCKETS (0)"]]);
  sidebarOpen = false;
  assert.deepEqual(headingsOf(App), [[1, "Port Harbour"]]);

  const conns = [listenerAt(3000, { project: "shop", project_root: "/srv/shop" }), listenerAt(5432)];
  assert.deepEqual(headingsOf(SocketsTab, { snapshot: { ts: 1, conns }, selected: conns[0], filterText: "", setFilterText() {}, onSelect() {} }),
    [[2, "SELECTED"], [2, "SOCKETS (2)"], [3, "shop"], [3, "Other sockets"]]);
  assert.deepEqual(headingsOf(HelpDialog, { onClose() {} }).map(([level]) => level), [2, 3]);
});

test("About, which has no control, can be scrolled with the keyboard, and shows that it has it", () => {
  const panel = (name) => find(TabPanel({ name, children: "words" }), "div")[0].props;
  assert.equal(panel("about").tabIndex, 0);
  assert.ok(panel("about").role && panel("about")["aria-label"], "a screen reader says what it is");
  for (const name of ["sockets", "docker", "log", "settings"]) assert.equal(panel(name).tabIndex, undefined, `${name} has controls to stop at`);
  const [ring] = css.match(/^[^{}\n]*\{ outline: 2px solid var\(--focus\); outline-offset: -2px; \}/m);
  assert.ok(ring.includes(`.${panel("about").className}:focus-visible`), ring);
});

test("what has not been found yet is written as clearly as the rest", () => {
  assert.doesNotMatch(source("inspector/AboutTab.tsx"), /opacity/);
  const usual = (name) => new RegExp(`^  --${name}: (#[\\da-f]{6});`, "m").exec(css)[1];
  assert.ok(contrast(usual("dim"), usual("panel")) >= 4.5);
});
