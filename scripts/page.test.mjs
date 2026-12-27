// The page around the picture: its headings, what the keyboard can do there, the help and the footer.
import assert from "node:assert/strict";
import test from "node:test";
import { listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { contrast } from "./scene-paper.mjs";
import { source, usual } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const { ACTION_LABELS } = loadWebview('export { ACTION_LABELS } from "../../src/rows";');
const css = source("controls.css");
const controls = (extra) => ({ type: "controls", muted: false, visible: true, closed: false, docker: true, ...extra });
const snapshot = (conns, extra) => ({ type: "snapshot", data: { ts: 1, scan_ms: 12, listening_only: true, conns, ...extra } });
const headings = ({ all }) => all("h1, h2, h3").map((heading) => `${heading.nodeName} ${heading.getAttribute("aria-label") ?? textOf(heading)}`);

test("the page has one heading of the first level, and below it none is skipped", async (t) => {
  const page = await openPage(t, { hasSeenTutorial: true });
  await page.say(controls());
  await page.say(snapshot([listenerAt(3000, { project: "shop", project_root: "/srv/shop" }), listenerAt(5432)]));
  assert.deepEqual(headings(page), ["H1 Port Harbour"]);
  await page.press("Expand sidebar");
  assert.deepEqual(headings(page), ["H1 Port Harbour", "H2 2 ports", "H3 shop", "H3 Without a project"]);
  await page.press("Show help");
  assert.deepEqual(headings(page).slice(4), [
    "H2 Port Harbour", "H3 What the lamps say", "H3 Who lies in the harbour", "H3 What a berth tells", "H3 What you can do", "H3 Without a mouse"
  ]);
  await page.say(controls({ closed: true }));
  assert.deepEqual(headings(page), ["H1 Port Harbour"]);
});

test("About, which has no control, can be scrolled with the keyboard, and shows that it has it", async (t) => {
  const page = await openPage(t, { sidebarOpen: true });
  const [ring] = css.match(/^[^{}\n]*\{ outline: 2px solid var\(--focus\); outline-offset: -2px; \}/m);
  assert.ok(ring.includes(".tab-panel:focus-visible"), ring);
  for (const name of ["Docker", "Log", "Settings", "About", "Ports"]) {
    await page.press(name);
    const [panel] = page.all(".tab-panel");
    const [stop, role, label] = ["tabindex", "role", "aria-label"].map((attribute) => panel.getAttribute(attribute));
    assert.deepEqual([stop, role, label], name === "About" ? ["0", "region", "About"] : [null, null, null], name);
  }
});

test("what has not been found yet is written as clearly as the rest", () => {
  assert.doesNotMatch(source("inspector/AboutTab.tsx"), /opacity/);
  assert.ok(contrast(usual["--dim"], usual["--panel"]) >= 4.5);
});

test("the footer tells how long a scan took, but not while the harbour is asked to stand still", async (t) => {
  for (const paused of [false, true]) {
    const page = await openPage(t, { hasSeenTutorial: true, scene: { paused } });
    const footer = () => page.all(".scan-status").map((line) => [textOf(line), line.getAttribute("title")]);
    await page.say(controls());
    await page.say(snapshot([listenerAt(3000)]));
    assert.deepEqual(page.all(".tally").map(textOf), ["1 port"]);
    const first = footer();
    await page.say(snapshot([listenerAt(3000)], { ts: 2, scan_ms: 19 }));
    const words = (ms) => `Live${paused ? "" : ` · last scan ${ms} ms`}`;
    assert.deepEqual([first, footer()], [12, 19].map((ms) => [[words(ms), words(ms)]]));
    await page.say({ type: "error", message: "no scanner" });
    assert.deepEqual(footer(), [["error: no scanner", "error: no scanner"]]);
  }
});

test("the help says what the log and a watch are for, and names the button as it is", async (t) => {
  const page = await openPage(t);
  const help = page.all("dd").map(textOf).join(" ");
  assert.match(help, /Log tells what started, stopped, restarted or took over a port/);
  assert.ok(help.includes(ACTION_LABELS.watch) && help.includes("with every view closed"), help);
});

test("whoever comes from VS Code for the log or a listener finds no help in the way, and still gets the first one later", async (t) => {
  const row = listenerAt(3000);
  for (const [message, titles, target] of [
    [{ type: "show" }, ["H1 Port Harbour", "H2 0 entries"], "log"],
    [{ type: "show", row }, ["H1 Port Harbour", "H2 3000", "H2 1 port"], "selected-socket chosen"]
  ]) {
    const page = await openPage(t);
    const isHelpOpen = () => page.all("dialog").some(({ open }) => open);
    assert.ok(isHelpOpen(), "it comes by itself the first time");
    await page.say(controls());
    await page.say(snapshot([row]));
    await page.say(message);
    assert.ok(!isHelpOpen(), target);
    assert.deepEqual(headings(page), titles);
    assert.equal(page.document.activeElement.getAttribute("class"), target);
    assert.equal(page.kept.hasSeenTutorial, undefined, "nobody has read it");

    await page.press("Show help");
    assert.ok(isHelpOpen());
    await page.say(message);
    assert.ok(!isHelpOpen(), target);
  }
});
