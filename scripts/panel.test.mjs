// What the page around the picture says first, and in which colours.
import assert from "node:assert/strict";
import test from "node:test";
import { held, missing } from "./berths.mjs";
import { frame, listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { files, source, styles, usual } from "./theme.mjs";

const DEV = "npm: dev";
const WEB = listenerAt(3000, { pid: 30, framework: "Next.js", project: "web", project_root: "/srv/shop" });
const FLASK = listenerAt(5000, { pid: 50, framework: "Flask", project: "weather-station", project_root: "/srv/weather" });
const OTHER = listenerAt(9000, { pid: 90, process: "nginx", load: { memory_bytes: 48e7, processes: 2, cpu_percent: 12 } });
const EXPECTED = [
  held("up", WEB), { ...missing(5000, "Search"), now: { is: "taken", row: FLASK, by: { program: "Flask", project: "weather-station" } }, free: 5001 },
  missing(8025, "Mail"),
  missing(8080, "Queue", { starter: DEV, start: { is: "coming" } }), missing(8090, "Admin", { starter: DEV, start: { is: "silent" } })
];

/** The page as the host fills it. */
async function open(t, { conns = [WEB, FLASK, OTHER], expected = EXPECTED, ...kept } = {}) {
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true, ...kept });
  await page.say({ type: "snapshot", data: frame(...conns) }, { type: "expected", ports: expected });
  const within = (element, selector) => page.all(selector).filter((other) => element.contains(other));
  /** The first words of this kind in a row. A space that keeps words together is one like all others. */
  const words = (row, selector) => within(row, selector).map((part) => textOf(part).replaceAll("\u00a0", " "));
  return { ...page, within, words, rows: () => page.all(".row") };
}

test("whatever needs somebody stands above all other ports, with its sign, its word and what can be done", async (t) => {
  const { rows, words, within, all } = await open(t);
  assert.deepEqual(rows().map((row) => [words(row, "b")[0], words(row, ".state")[0], within(row, "svg").length, ...words(row, ".answer")]), [
    ["5000", "Taken", 1, "By Flask · weather-station", "5001 is free"],
    ["8025", "Missing", 1, "Nothing listens"],
    ["8080", "Starting", 1, `${DEV} is on its way`],
    ["8090", "Late", 1, `${DEV} was started, but nothing listens yet`],
    ["3000", "Idle", 1], ["5000", "Taken", 1], ["9000", "Idle", 1]
  ]);
  assert.ok(all("button").some((button) => textOf(button) === "Start missing…"));
});

test("the row of a server begins with what the project calls its port, also while it is up", async (t) => {
  const { rows, words, all, say } = await open(t);
  const names = () => rows().filter((row) => words(row, "b")[0] === "3000").map((row) => words(row, ".name")[0]);
  assert.deepEqual(names(), ["Web app · Next.js · web"]);
  const title = all(".name").find((name) => textOf(name).startsWith("Web app")).getAttribute("title");
  assert.equal(title, "Web app · Next.js · web");
  await say({ type: "expected", ports: [] });
  assert.deepEqual(names(), ["Next.js · web"]);
});

test("the heading counts the ports and has the orders beside it, and the load stands in the small print", async (t) => {
  const { all, within, rows, words } = await open(t);
  const heading = all("header").find((header) => within(header, "h2").some((title) => textOf(title) === "3 ports"));
  assert.ok(heading, "a heading that counts the ports");
  assert.deepEqual(within(heading, "button").map(textOf), ["By project", "By memory", "By CPU"]);
  assert.deepEqual(rows().map((row) => words(row, ".more").join()).filter((more) => /MB/.test(more)).map((more) => more.match(/480 MB.*core/)?.[0]), ["480 MB · 12% of one core"]);
});

test("the counts and the heading agree on how many ports there are, whatever these speak, and call no connection a port", async (t) => {
  const { all, within, say } = await open(t);
  const conns = [WEB, FLASK, listenerAt(5353, { proto: "UDP", process: "dns", clients: undefined })];
  const connection = listenerAt(3000, { ...WEB, state: "ESTABLISHED", remote: "127.0.0.1:50000", clients: undefined });
  for (const [rows, heading] of [[conns, "3 ports"], [[...conns, connection], "4 sockets"]]) {
    await say({ type: "snapshot", data: { ...frame(...rows), listening_only: rows === conns } });
    assert.ok(within(all(".tally")[0], "span").map(textOf).includes("3 ports"), heading);
    assert.ok(all("h2").map(textOf).includes(heading), heading);
  }
});

test("what the harbour says over the picture is text, one below the other, and only while the list does not say it", async (t) => {
  const { all, within, press, say } = await open(t);
  const docker = { type: "docker_event", data: { action: "start", name: "shop-db-1", image: "postgres:17", id: "c0de" } };
  const column = () => all(".over-sky")[0]?.children.map((part) => part.getAttribute("class"));
  assert.deepEqual(column(), []);
  await press("Collapse sidebar");
  assert.deepEqual(column(), ["tally"]);
  assert.deepEqual(within(all(".tally")[0], "span").map(textOf), ["1 taken", "2 missing", "1 starting", "3 ports"]);
  await say(docker);
  assert.deepEqual(column(), ["tally", "docker-news"]);
  assert.equal(textOf(all(".docker-news")[0]), "start shop-db-1");
});

test("the counts say that all are up only if nobody doubts it, and only what needs somebody has a sign", async (t) => {
  const { all, within, say } = await open(t, { conns: [WEB, OTHER], expected: [held("up", WEB), held("up", OTHER)] });
  const counts = () => within(all(".tally")[0], "span").map((count) => [textOf(count), within(count, "svg").length]);
  assert.deepEqual(counts(), [["2 of 2 expected are up", 0], ["2 ports", 0]]);
  await say({ type: "expected", ports: [held("up", WEB), held("unclear", OTHER)] });
  assert.deepEqual(counts(), [["1 of 2 expected are up, 1 may be", 0], ["2 ports", 0]]);
  await say({ type: "expected", ports: [held("up", WEB), held("unclear", OTHER), missing(8025)] });
  assert.deepEqual(counts(), [["1 missing", 1], ["2 ports", 0]]);
});

test("the settings begin with the ports that a project expects", async (t) => {
  const { all, press } = await open(t);
  await press("Settings");
  assert.equal(textOf(all("h2")[0]), "Expected ports");
  // The number beside it is for the eye, and a screen reader hears the same as the value.
  const [volume] = all("input").filter((input) => input.getAttribute("type") === "range");
  assert.deepEqual(["aria-label", "aria-valuetext"].map((name) => volume.getAttribute(name)), ["Volume", "50%"]);
  assert.equal(volume.parentNode.children.filter((part) => textOf(part) === "50")[0].getAttribute("aria-hidden"), "true");
});

test("a scan that finds nothing is not called a missing one", async (t) => {
  const { all, press, say } = await open(t, { conns: [], expected: [] });
  await press("About");
  const says = () => all(".fine-print").map(textOf).join();
  assert.match(says(), /No program has a socket open\./);
  await say({ type: "error", message: "no scanner" });
  assert.match(says(), /No scan to show\./);
});

// The old help and the old zoom buttons still call colours by what they were once.
const OLD_NAMES = /--(?:pink|cyan|green|yellow|purple|red|orange)\b|\bNEON\b/;
const NOT_YET = ["HelpDialog.tsx", "theme.css"];

test("no part of the panel sets a colour by hand, or calls it by what it was once", () => {
  const own = files.filter((file) => !file.startsWith("harbor/") && !NOT_YET.includes(file));
  assert.ok(own.includes("inspector/controls.tsx"));
  assert.deepEqual(own.filter((file) => OLD_NAMES.test(source(file))), []);
  assert.deepEqual(own.filter((file) => file.startsWith("inspector/") && /#[\da-f]{6}\b/i.test(styles(file))), []);
});

test("the page that says that its files are missing has the colours of the others", () => {
  const page = source("../../src/views.ts").match(/FALLBACK_HTML = `([^`]*)`/)[1];
  const colors = page.match(/#[\da-f]{3,6}\b/gi);
  assert.ok(colors.length > 1);
  for (const color of colors) assert.ok(Object.values(usual).includes(color), color);
});
