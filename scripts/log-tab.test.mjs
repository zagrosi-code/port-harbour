import assert from "node:assert/strict";
import test from "node:test";
import { loadWebview } from "./webview.mjs";

process.env.TZ = "Asia/Kolkata";

const {
  createElement, renderToStaticMarkup, posted, text, find, buttons, labels,
  HarbourControls, LogTab, LogTools, NOTHING_HEARD, Sidebar, WatchList, defaultSceneSettings, hear, listed, readAudioSettings
} = loadWebview(`
  export { HarbourControls } from "./HarbourControls";
  export { Sidebar } from "./Sidebar";
  export { LogTab, LogTools, WatchList } from "./inspector/LogTab";
  export { listed } from "./inspector/logEntries";
  export { readAudioSettings } from "./settings";
  export { NOTHING_HEARD, hear } from "./useLog";
  export { defaultSceneSettings } from "./types";
`);

const HOUR = 3_600_000;
/** 17:30 where this runs. */
const NOON = Date.UTC(2026, 5, 16, 12);
const SHOP = { project: "shop", program: "Next.js" };
const up = { ms: 3 * HOUR, atLeast: false };
const started = (id, extra) => ({ id, kind: "started", port: 3000, server: SHOP, at: NOON, ...extra });

const plain = (html) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
function draw(log, { watches = [], query = "" } = {}) {
  const html = renderToStaticMarkup(createElement(LogTab, { log, watches, visible: true, query, setQuery() {} }));
  const all = (tag) => [...html.matchAll(new RegExp(`<${tag}[ >].*?</${tag}>`, "g"))].map(([found]) => plain(found));
  return { html, text: plain(html), entries: all("li"), days: all("h3"), buttons: all("button") };
}

test("an entry has the port, whose server it was, the time and what happened", () => {
  const { entries, days, text, buttons } = draw([
    started(4, { kind: "replaced", port: 8080, server: { project: "shop", container: "shop-web-1" }, previous: { program: "nginx" }, up }),
    started(3, { kind: "restarted", restarts: 12, from: NOON - HOUR, up }),
    started(2, { kind: "stopped", from: NOON - HOUR, up: { ms: 3 * HOUR, atLeast: true } }),
    started(1, { server: {}, port: 80 })
  ]);
  assert.deepEqual(entries, [
    "8080 shop-web-1 · shop 17:30 Took over from nginx , which had been up 3 h",
    "3000 Next.js · shop 16:30–17:30 Restarted 12 times , had been up 3 h before",
    "3000 Next.js · shop 16:30–17:30 Stopped while nobody was looking , had been up at least 3 h",
    "80 Unknown program 17:30 Started"
  ]);
  assert.deepEqual(days, ["Tuesday 16 June"]);
  assert.match(text, /LOG \(4\)/);
  assert.deepEqual(buttons, ["All", "Started", "Stopped", "Restarted", "Replaced", "Export…", "Clear log"]);
});

test("entries are listed by day, and a span that began on another one says so", () => {
  const night = Date.UTC(2026, 5, 15, 20);
  const { entries, days, html } = draw([
    started(3), started(2, { kind: "stopped", up, at: NOON - 9 * HOUR, from: night - 7 * HOUR }), started(1, { at: night }), started(0, { at: night - 2 * HOUR })
  ]);
  assert.deepEqual(days, ["Tuesday 16 June", "Monday 15 June"]);
  assert.match(entries[1], / 15 Jun 18:30–08:30 Stopped while nobody was looking/);
  assert.deepEqual(entries.map((entry) => entry.match(/\d\d:\d\d(?= \w)/)[0]), ["17:30", "08:30", "01:30", "23:30"]);
  assert.match(html, /<time dateTime="2026-06-16T17:30:00\+05:30"/i);
  assert.doesNotMatch(draw([started(0, { kind: "restarted", restarts: 3, from: NOON - 30_000, up })]).text, /17:30–17:30/);
});

test("names are shown as text", () => {
  const { html } = draw([started(0, { server: { project: "<img src=x>", program: "<b>" } })], {
    watches: [{ port: 1, name: { program: "<script>" }, now: { is: "taken", by: { program: "<i>" } } }]
  });
  assert.doesNotMatch(html, /<img|<b>|<script|<i>/);
});

test("a filter narrows the list, and an empty one says why", () => {
  const log = [started(1, { port: 5173, server: { project: "blog", program: "Vite" } }), started(0)];
  assert.deepEqual(draw(log, { query: "blog" }).entries.length, 1);
  assert.match(draw(log, { query: "blog" }).text, /LOG \(1\)/);
  const none = draw(log, { query: "nowhere" });
  assert.deepEqual(none.entries, []);
  assert.match(none.text, /No matching entries/);
  const empty = draw([]);
  assert.match(empty.text, /No entries yet/);
  assert.match(empty.text, /Watch port/, "an empty log is the place to learn of the other way");
});

test("newer entries wait, only an empty list takes them at once, and changed ones stay in their place", () => {
  const ids = ({ shown, waiting }) => [shown.map(({ id }) => id), waiting];
  const log = [started(3), started(2), started(1)];
  assert.deepEqual(ids(listed(log, 3)), [[3, 2, 1], 0]);
  assert.deepEqual(ids(listed(log, 1)), [[1], 2]);
  assert.deepEqual(ids(listed(log, -1)), [[3, 2, 1], 0]);
  assert.deepEqual(ids(listed([], 3)), [[], 0]);
  const amended = [started(3), { ...started(2), kind: "stopped" }, started(1)];
  assert.deepEqual(listed(amended, 2).shown.map(({ kind }) => kind), ["stopped", "started"]);
});

test("the page keeps what the host says of the log and the watches, and whether it is in sight", () => {
  const log = [started(1)];
  const watches = [{ port: 3000, name: SHOP, now: { is: "up" } }];
  const controls = (visible) => ({ type: "controls", muted: false, visible, closed: false, docker: true });
  const told = [
    [{ type: "log", entries: log }, { log }], [{ type: "watches", watches }, { watches }], [controls(false), { visible: false }],
    [controls(true), { visible: true }], [{ type: "log", entries: [] }, { log: [] }]
  ];
  let known = NOTHING_HEARD;
  assert.deepEqual(known, { log: [], watches: [], visible: true });
  for (const [message, news] of told) {
    const before = known;
    known = hear(known, message);
    assert.deepEqual(known, { ...before, ...news });
  }
  for (const other of [controls(true), { type: "snapshot", data: {} }, { type: "show" }, {}, null, undefined, "log"]) {
    assert.equal(hear(known, other), known, "the same, so that nothing is drawn again");
  }
});

test("nothing in the tab speaks up by itself", () => {
  const { html } = draw([started(1), started(0)], { watches: [{ port: 3000, name: SHOP, now: { is: "up" } }] });
  assert.doesNotMatch(html, /aria-live|role="(status|alert|log|timer|marquee)"/);
});

const press = (node, label) => {
  posted.length = 0;
  buttons(node).find((button) => text(button) === label).props.onClick();
  return [...posted];
};

test("the buttons above the list keep their places, and say what they are about to do", () => {
  const calls = [];
  const tools = (props) => LogTools({
    waiting: 0, canExport: true, canClear: true, onShowNew: () => calls.push("new"), onExport: () => calls.push("export"), onClear: () => calls.push("clear"), ...props
  });
  assert.deepEqual(labels(tools()), ["Export…", "Clear log"]);
  assert.deepEqual(labels(tools({ waiting: 12 })), ["12 new", "Export…", "Clear log"]);
  const [button] = buttons(tools({ waiting: 1 }));
  assert.match(button.props["aria-label"], /1 new/);
  for (const label of ["1 new", "Export…", "Clear log"]) press(tools({ waiting: 1 }), label);
  assert.deepEqual(calls, ["new", "export", "clear"]);
  for (const label of ["Export…", "Clear log"]) press(tools({ canExport: false, canClear: false }), label);
  assert.equal(calls.length, 3, "there is nothing to export or to clear");
});

test("the watched ports are listed with their state, and each can be ended", () => {
  const watches = [
    { port: 3000, name: SHOP, now: { is: "up" } }, { port: 4000, name: { project: "blog" }, now: { is: "down" } },
    { port: 5432, name: { project: "shop", container: "shop-db-1" }, now: { is: "taken", by: { program: "postgres" } } },
    { port: 6000, name: SHOP, now: { is: "taken", by: SHOP } }, { port: 7000, name: SHOP }
  ];
  const { entries, text: all } = draw([], { watches });
  assert.match(all, /WATCHED \(5\)/);
  assert.deepEqual(entries, [
    "3000 Next.js · shop End watch Listening", "4000 blog End watch Nothing listens", "5432 shop-db-1 · shop End watch Now postgres",
    "6000 Next.js · shop End watch Now another Next.js · shop", "7000 Next.js · shop End watch Not scanned right now"
  ]);
  const list = WatchList({ watches });
  assert.deepEqual(find(list, "button").map(({ props }) => props.title), [3000, 4000, 5432, 6000, 7000].map((port) => `Stop watching port ${port}`));
  assert.deepEqual(press(list, "End watch"), [{ type: "endWatch", port: 3000 }]);
  assert.doesNotMatch(draw([started(0)]).text, /WATCHED/);
});

test("the inspector has a tab for the log, and counts one thing as one", () => {
  const conns = [{ port: 3000, proto: "TCP", state: "LISTEN", pid: 1, process: "node", user: "dev", local: "*:3000", remote: "*:*", service: "", ipv6: false, clients: 1 }];
  const docker = { available: true, containers: [{ id: "1", name: "a", state: "running", ports: [] }], images: [{}], scan_ms: 1 };
  const sidebar = plain(renderToStaticMarkup(createElement(Sidebar, {
    snapshot: { ts: NOON, scan_ms: 1, listening_only: true, conns }, docker, dockerEnabled: true, selected: null, recentEvents: [],
    audioSettings: readAudioSettings(null), sceneSettings: defaultSceneSettings(), open: true,
    onToggleOpen() {}, onAudioChange() {}, onSceneChange() {}, onSelect() {}
  })));
  assert.match(sidebar, /1 socket · 1 container · 1 client /);
  assert.match(sidebar, /sockets docker log settings about/);

  const footer = (extra) => text(createElement(HarbourControls, {
    status: "live", docker: { ...docker, ...extra }, muted: false, dockerEnabled: true, onToggleMute() {}, onHelp() {}
  }));
  assert.match(footer(), /1 container · 1 image/);
  assert.match(footer({ containers: [], images: [{}, {}] }), /0 containers · 2 images/);
});
