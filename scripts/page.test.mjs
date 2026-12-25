// The page around the picture: its headings, what the keyboard can do there, the help and the footer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { contrast } from "./scene-paper.mjs";
import { loadWebview } from "./webview.mjs";

const { ACTION_LABELS } = loadWebview('export { ACTION_LABELS } from "../../src/rows";');
const source = (file) => readFileSync(new URL(`../webview-ui/src/${file}`, import.meta.url), "utf8");
const css = source("controls.css");
const controls = (extra) => ({ type: "controls", muted: false, visible: true, closed: false, docker: true, ...extra });
const snapshot = (conns, extra) => ({ type: "snapshot", data: { ts: 1, scan_ms: 12, listening_only: true, conns, ...extra } });
const headings = ({ all }) => all("h1, h2, h3").map((heading) => `${heading.nodeName} ${textOf(heading)}`);

test("the page has one heading of the first level, and below it none is skipped", async (t) => {
  const page = await openPage(t, { hasSeenTutorial: true });
  await page.say(controls());
  await page.say(snapshot([listenerAt(3000, { project: "shop", project_root: "/srv/shop" }), listenerAt(5432)]));
  assert.deepEqual(headings(page), ["H1 Port Harbour"]);
  await page.press("Expand sidebar");
  assert.deepEqual(headings(page), ["H1 Port Harbour", "H2 SOCKETS (2)", "H3 shop", "H3 Other sockets"]);
  await page.press("Show help");
  assert.deepEqual(headings(page).slice(4), ["H2 PORT HARBOUR", "H3 Without a mouse"]);
  await page.say(controls({ closed: true }));
  assert.deepEqual(headings(page), ["H1 Port Harbour"]);
});

test("About, which has no control, can be scrolled with the keyboard, and shows that it has it", async (t) => {
  const page = await openPage(t, { sidebarOpen: true });
  const [ring] = css.match(/^[^{}\n]*\{ outline: 2px solid var\(--focus\); outline-offset: -2px; \}/m);
  assert.ok(ring.includes(".tab-panel:focus-visible"), ring);
  for (const name of ["docker", "log", "settings", "about", "sockets"]) {
    await page.press(name);
    const [panel] = page.all(".tab-panel");
    const [stop, role, label] = ["tabindex", "role", "aria-label"].map((attribute) => panel.getAttribute(attribute));
    assert.deepEqual([stop, role, label], name === "about" ? ["0", "region", "About"] : [null, null, null], name);
  }
});

test("what has not been found yet is written as clearly as the rest", () => {
  assert.doesNotMatch(source("inspector/AboutTab.tsx"), /opacity/);
  const usual = (name) => new RegExp(`^  --${name}: (#[\\da-f]{6});`, "m").exec(css)[1];
  assert.ok(contrast(usual("dim"), usual("panel")) >= 4.5);
});

test("the footer tells how long a scan took, but not while the harbour is asked to stand still", async (t) => {
  for (const paused of [false, true]) {
    const page = await openPage(t, { hasSeenTutorial: true, scene: { paused } });
    const footer = () => page.all(".scan-status").map((line) => [textOf(line), line.getAttribute("title")]);
    await page.say(controls());
    await page.say(snapshot([listenerAt(3000)]));
    const first = footer();
    await page.say(snapshot([listenerAt(3000)], { ts: 2, scan_ms: 19 }));
    const words = (ms) => `live · 1 socket${paused ? "" : ` · scan ${ms}ms`}`;
    assert.deepEqual([first, footer()], [12, 19].map((ms) => [[words(ms), words(ms)]]));
    await page.say({ type: "error", message: "no scanner" });
    assert.deepEqual(footer(), [["error: no scanner", "error: no scanner"]]);
  }
});

test("the help says what the log and a watch are for, and names the button as it is", async (t) => {
  const page = await openPage(t);
  const [help = ""] = page.all("li").map(textOf).filter((line) => line.startsWith("Open Log "));
  assert.match(help, /started, stopped, restarted or took over a port/);
  assert.ok(help.includes(ACTION_LABELS.watch) && help.includes("with every view closed"), help);
});

test("whoever comes from VS Code for the log or a listener finds no help in the way, and still gets the first one later", async (t) => {
  const row = listenerAt(3000);
  for (const [message, title, target] of [[{ type: "show" }, "H2 LOG (0)", "log"], [{ type: "show", row }, "H2 SELECTED", "selected-socket"]]) {
    const page = await openPage(t);
    const isHelpOpen = () => page.all("dialog").some(({ open }) => open);
    assert.ok(isHelpOpen(), "it comes by itself the first time");
    await page.say(controls());
    await page.say(snapshot([row]));
    await page.say(message);
    assert.ok(!isHelpOpen(), title);
    assert.ok(headings(page).includes(title), headings(page).join());
    assert.equal(page.document.activeElement.getAttribute("class"), target);
    assert.equal(page.kept.hasSeenTutorial, undefined, "nobody has read it");

    await page.press("Show help");
    assert.ok(isHelpOpen());
    await page.say(message);
    assert.ok(!isHelpOpen(), title);
  }
});
