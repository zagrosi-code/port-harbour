import assert from "node:assert/strict";
import test from "node:test";
import { followed, styles, usual } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

process.env.TZ = "Asia/Kolkata";

const {
  createElement, renderToStaticMarkup, posted, text, find, buttons, labels,
  HarbourControls, LogTab, LogTools, NOTHING, NOTHING_HEARD, Sidebar, WatchList,
  defaultSceneSettings, filterLog, focusLate, hear, listed, readAudioSettings
} = loadWebview(`
  export { filterLog } from "../../src/log";
  export { HarbourControls } from "./HarbourControls";
  export { Sidebar } from "./Sidebar";
  export { LogTab, LogTools, WatchList } from "./inspector/LogTab";
  export { NOTHING, listed } from "./inspector/logEntries";
  export { readAudioSettings } from "./settings";
  export { focusLate } from "./useFocusReturn";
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
    "8080 shop-web-1 · shop 17:30 Took over from nginx, which had been up 3 h",
    "3000 Next.js · shop 16:30–17:30 Restarted 12 times, had been up 3 h before",
    "3000 Next.js · shop 16:30–17:30 Stopped while nobody was looking, had been up at least 3 h",
    "80 Unknown program 17:30 Started"
  ]);
  assert.deepEqual(days, ["Tuesday 16 June"]);
  assert.match(text, /\b4 entries\b/);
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

test("an entry that goes on past midnight stays among those of the day on which it began", () => {
  const minute = 60_000;
  const midnight = Date.UTC(2026, 5, 15, 18, 30);
  const row = { restarts: 9, from: midnight - 10 * minute, at: midnight + 10 * minute, up };
  const { entries, days } = draw([
    started(3, { at: midnight + 5 * minute }), started(2, { at: midnight - 5 * minute }), started(1, { kind: "restarted", ...row }),
    started(0, { kind: "stopped", ...row })
  ]);
  assert.deepEqual(days, ["Tuesday 16 June", "Monday 15 June"]);
  assert.deepEqual(entries.map((entry) => entry.match(/shop (.*) (?:Started|Stopped|Restarted)/)[1]), [
    "00:05", "23:55", "23:50–16 Jun 00:10", "23:50–16 Jun 00:10"
  ]);
});

test("an entry keeps its place under a day also when it becomes one about restarts", () => {
  // Nobody was looking during the night, and in the morning it crashes.
  const night = { from: NOON - 24 * HOUR, up };
  const log = (kind) => [started(2, { at: NOON + 1000 }), started(1, { kind, restarts: 1, ...night }), started(0, { at: NOON - 1000 })];
  for (const [kind, words] of [["restarted", "Restarted while nobody was looking"], ["stopped", "Stopped after 1 restart"]]) {
    const { entries, days } = draw(log(kind));
    assert.deepEqual(days, ["Tuesday 16 June"]);
    assert.deepEqual(entries.map((entry) => entry.match(/shop (.*) (?:Started|Stopped|Restarted)/)[1]), ["17:30", "15 Jun 17:30–17:30", "17:29"]);
    assert.match(entries[1], new RegExp(words));
  }
  // Without anything older the day is that of the time which stands there.
  assert.deepEqual(draw(log("restarted").slice(1, 2)).days, ["Tuesday 16 June"]);
});

test("names are shown as text", () => {
  const { html } = draw([started(0, { server: { project: "<img src=x>", program: "<b>" } })], {
    watches: [{ port: 1, name: { program: "<script>" }, now: { is: "taken", by: { program: "<i>" } } }]
  });
  const names = html.replaceAll("<b>1</b>", "").replaceAll("<b>3000</b>", "");
  assert.doesNotMatch(names, /<img|<b>|<script|<i>/);
  for (const name of ["img src=x", "b", "script", "i"]) assert.ok(html.includes(`&lt;${name}&gt;`), name);
});

test("a filter narrows the list, and an empty one says why", () => {
  const log = [started(1, { port: 5173, server: { project: "blog", program: "Vite" } }), started(0)];
  assert.deepEqual(draw(log, { query: "blog" }).entries.length, 1);
  assert.match(draw(log, { query: "blog" }).text, /\b1 entry\b/);
  const none = draw(log, { query: "nowhere" });
  assert.deepEqual(none.entries, []);
  assert.match(none.text, /No matching entries/);
  const empty = draw([]);
  assert.match(empty.text, /No entries yet/);
  assert.match(empty.text, /Reloading or closing the window empties/, "only the memory holds it");
  assert.match(empty.text, /Watch port/, "an empty log is the place to learn of the other way");
});

/** Somebody who looks at the list while the log grows. `look` gives the entries on the page, and how many wait. */
function reader() {
  let seen = NOTHING;
  const look = (found, isRead = true) => {
    const now = listed(found, seen, isRead);
    seen = now.seen;
    assert.equal(listed(found, seen, isRead).seen, seen, "drawing it again changes nothing");
    return [now.shown.map(({ id }) => id), now.waiting];
  };
  return { look, ask: () => { seen = NOTHING; } };
}

test("what has not been shown waits until somebody asks for it, and only an empty list takes it at once", () => {
  const { look, ask } = reader();
  const log = [5, 4, 3, 2, 1].map((id) => started(id));
  assert.deepEqual(look([]), [[], 0]);
  assert.deepEqual(look(log.slice(3)), [[2, 1], 0]);
  assert.deepEqual(look(log.slice(2)), [[2, 1], 1]);
  assert.deepEqual(look(log.slice(1)), [[2, 1], 2]);
  ask();
  assert.deepEqual(look(log.slice(1)), [[4, 3, 2, 1], 0]);
  assert.deepEqual(look(log), [[4, 3, 2, 1], 1]);
  assert.deepEqual(look([]), [[], 0], "the log was cleared");
  assert.deepEqual(look([started(6)]), [[6], 0]);
});

test("out of sight the list goes on, and stands still again as soon as somebody sees it", () => {
  const { look } = reader();
  const log = [4, 3, 2, 1].map((id) => started(id));
  look(log.slice(3));
  assert.deepEqual(look(log.slice(2), false), [[2, 1], 0]);
  assert.deepEqual(look(log.slice(1), false), [[3, 2, 1], 0]);
  assert.deepEqual(look(log.slice(1)), [[3, 2, 1], 0]);
  assert.deepEqual(look(log), [[3, 2, 1], 1]);
});

test("an entry that is put right keeps its place, and one that a filter finds only then waits as well", () => {
  const { look } = reader();
  const log = [started(3, { kind: "stopped" }), started(2, { kind: "restarted" }), started(1, { kind: "restarted" })];
  const restarted = (entries) => filterLog(entries, "Restarted", "");
  assert.deepEqual(look(restarted(log.slice(1))), [[2, 1], 0]);
  assert.deepEqual(look(restarted(log)), [[2, 1], 0]);
  assert.deepEqual(look(restarted([started(3, { kind: "restarted" }), ...log.slice(1)])), [[2, 1], 1], "it was the newest, which the filter had left out");
});

test("under a filter, what has left the list waits like any other when it is found again", () => {
  const { look, ask } = reader();
  // The newest one crashes again and again, and each time it stops for a moment.
  const log = (kind) => filterLog([started(5, { kind }), started(4, { kind: "restarted" }), started(3, { kind: "restarted" })], "Restarted", "");
  assert.deepEqual(look(log("restarted")), [[5, 4, 3], 0]);
  assert.deepEqual(look(log("stopped")), [[4, 3], 0]);
  assert.deepEqual(look(log("restarted")), [[4, 3], 1]);
  assert.deepEqual(look(log("stopped")), [[4, 3], 0]);
  assert.deepEqual(look(log("restarted")), [[4, 3], 1]);
  ask();
  assert.deepEqual(look(log("restarted")), [[5, 4, 3], 0]);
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

test("a listener that comes into sight late gets the keyboard only if nobody has taken it elsewhere", (t) => {
  const { document } = globalThis;
  t.after(() => { globalThis.document = document; });
  const body = {};
  const calls = [];
  for (const [hasFocus, activeElement, expected] of [
    [true, body, 1],
    [true, {}, 0],
    // VS Code empties the focus of a page that loses it, so this is somebody who types in the editor.
    [false, body, 0]
  ]) {
    calls.length = 0;
    globalThis.document = { body, activeElement, hasFocus: () => hasFocus };
    focusLate({ focus: () => calls.push("focus") });
    focusLate(null);
    assert.equal(calls.length, expected);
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
  assert.match(all, /\b5 watched ports\b/);
  assert.deepEqual(entries, [
    "3000 Next.js · shop End watch Listening", "4000 blog End watch Nothing listens", "5432 shop-db-1 · shop End watch Now postgres",
    "6000 Next.js · shop End watch Now another Next.js · shop", "7000 Next.js · shop End watch Not known right now"
  ]);
  const list = WatchList({ watches });
  assert.deepEqual(find(list, "button").map(({ props }) => props.title), [3000, 4000, 5432, 6000, 7000].map((port) => `Stop watching port ${port}`));
  // Whether a server that is up has clients is not known here, so the first one has no sign, like the last.
  assert.deepEqual(find(list, "li").map((entry) => find(entry, "svg").length), [0, 1, 1, 1, 0]);
  assert.deepEqual(press(list, "End watch"), [{ type: "endWatch", port: 3000 }]);
  assert.doesNotMatch(draw([started(0)]).text, /watched port/);
});

test("the inspector has a tab for the log, and counts one thing as one", () => {
  const conns = [{ port: 3000, proto: "TCP", state: "LISTEN", pid: 1, process: "node", user: "dev", local: "*:3000", remote: "*:*", service: "", ipv6: false, clients: 1 }];
  const docker = { available: true, containers: [{ id: "1", name: "a", state: "running", ports: [] }], images: [{}], scan_ms: 1 };
  const sidebar = plain(renderToStaticMarkup(createElement(Sidebar, {
    snapshot: { ts: NOON, scan_ms: 1, listening_only: true, conns }, docker, dockerEnabled: true, expected: [], selection: { key: null }, recentEvents: [],
    audioSettings: readAudioSettings(null), sceneSettings: defaultSceneSettings(), tab: "sockets", open: true,
    onToggleOpen() {}, onAudioChange() {}, onSceneChange() {}, onSelect() {}
  })));
  assert.match(sidebar, /1 port 1 container Ports/);
  assert.match(sidebar, /3000 node 1 client Network/);
  assert.match(sidebar, /Ports Docker Log Settings About/);

  const footer = (extra) => text(createElement(HarbourControls, {
    status: "live", docker: { ...docker, ...extra }, muted: false, dockerEnabled: true, onToggleMute() {}, onHelp() {}
  }));
  assert.match(footer(), /1 container · 1 image/);
  assert.match(footer({ containers: [], images: [{}, {}] }), /0 containers · 2 images/);
});

test("the colours of the log have names, which a high-contrast theme can give other values", () => {
  const css = styles("inspector/log.css");
  const named = [...css.matchAll(/var\((--[\w-]+)\)/g)].map(([, name]) => name);
  assert.ok(named.length > 0);
  for (const name of named) assert.ok(usual[name] && followed[name], name);
  assert.equal(css.match(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(/gi), null);
});
