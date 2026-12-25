import assert from "node:assert/strict";
import test from "node:test";
import { listener, listenerAt, makeView, openHost } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

// Five and a half hours ahead of UTC. A mistake with hours or minutes shows there.
process.env.TZ = "Asia/Kolkata";

const { LOG_SCOPES, csvCell, eventLabel, filterLog, localTime, logFile, uptimeLabel, withChanges } = loadWebview(`
  export { LOG_SCOPES, csvCell, eventLabel, filterLog, localTime, logFile, uptimeLabel, withChanges } from "../../src/log";
`);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOON = Date.UTC(2026, 5, 16, 12);
const SHOP = { project: "shop", program: "Next.js" };
const BLOG = { project: "blog", program: "Vite" };

const started = (id, extra) => ({ id, kind: "started", port: 3000, server: SHOP, at: NOON, ...extra });
const stopped = (id, extra) => started(id, { kind: "stopped", up: { ms: 3 * HOUR, atLeast: false }, ...extra });

test("the newest entry comes first, one that was put right keeps its place, and the oldest are dropped", () => {
  const ids = (log) => log.map(({ id }) => id);
  const log = withChanges(withChanges([], [started(0), started(1)]), [stopped(2)]);
  assert.deepEqual(ids(log), [2, 1, 0]);

  const amended = withChanges(log, [stopped(1, { restarts: 4 }), started(3)]);
  assert.deepEqual(ids(amended), [3, 2, 1, 0]);
  assert.equal(amended[2].restarts, 4);
  assert.equal(log[1].restarts, undefined, "a view may still hold the log as it was");

  let full = [];
  for (let id = 0; id < 720; id += 3) full = withChanges(full, [started(id), started(id + 1), started(id + 2)]);
  assert.equal(full.length, 500);
  assert.deepEqual([full[0].id, full.at(-1).id], [719, 220]);
});

test("an entry says in words what happened and how long the server had been up", () => {
  const words = (entry) => [eventLabel(entry), uptimeLabel(entry)].filter(Boolean).join(", ");
  const least = (ms) => ({ ms, atLeast: true });
  const from = NOON - HOUR;
  for (const [entry, expected] of [
    [started(0), "Started"],
    [started(0, { from }), "Started while nobody was looking"],
    [stopped(0), "Stopped, had been up 3 h"],
    [stopped(0, { up: { ms: 5000, atLeast: false } }), "Stopped, had been up under 1 min"],
    [stopped(0, { up: least(3 * HOUR) }), "Stopped, had been up at least 3 h"],
    [stopped(0, { up: least(5000) }), "Stopped"],
    [stopped(0, { from, up: least(50 * HOUR) }), "Stopped while nobody was looking, had been up at least 2 days"],
    [stopped(0, { from, restarts: 1 }), "Stopped after 1 restart, had been up 3 h before"],
    [stopped(0, { from, restarts: 12 }), "Stopped after 12 restarts, had been up 3 h before"],
    [stopped(0, { kind: "restarted", restarts: 1 }), "Restarted, had been up 3 h"],
    [stopped(0, { kind: "restarted", restarts: 1, from }), "Restarted while nobody was looking, had been up 3 h"],
    [stopped(0, { kind: "restarted", restarts: 12, from }), "Restarted 12 times, had been up 3 h before"],
    [stopped(0, { kind: "replaced", server: BLOG, previous: SHOP }), "Took over from Next.js · shop, which had been up 3 h"],
    [stopped(0, { kind: "replaced", server: BLOG, previous: {}, up: least(0) }), "Took over from Unknown program"],
    [stopped(0, { kind: "replaced", previous: SHOP }), "Took over from another Next.js · shop, which had been up 3 h"]
  ]) assert.equal(words(entry), expected);
});

test("a filter finds an entry by its kind, its port and all of its names, also those of what it replaced", () => {
  const database = { project: "shop", container: "shop-db-1" };
  const log = [
    started(3, { port: 5432, server: database }), stopped(2, { kind: "replaced", server: BLOG, previous: { program: "nginx" } }),
    stopped(1), started(0)
  ];
  const found = (scope, query = "") => filterLog(log, scope, query).map(({ id }) => id);
  assert.deepEqual(LOG_SCOPES.map((scope) => found(scope)), [[3, 2, 1, 0], [3, 0], [1], [], [2]]);
  for (const [query, expected] of [
    ["", [3, 2, 1, 0]], ["  SHOP ", [3, 1, 0]], ["5432", [3]], ["db-1", [3]], ["next.js", [1, 0]], ["next.js · shop", [1, 0]],
    ["nginx", [2]], ["stopped", []]
  ]) assert.deepEqual(found("All", query), expected, query);
  assert.deepEqual(found("Started", "3000"), [0]);
});

test("a time is local and says how far that is from UTC", () => {
  assert.equal(localTime(NOON + 5000), "2026-06-16T17:30:05+05:30");
  assert.equal(new Date(localTime(NOON)).getTime(), NOON);
  process.env.TZ = "America/St_Johns";
  assert.deepEqual([NOON, Date.UTC(2026, 0, 1, 2)].map(localTime), ["2026-06-16T09:30:00-02:30", "2025-12-31T22:30:00-03:30"]);
  process.env.TZ = "Asia/Kolkata";
});

const log = [
  stopped(2, { kind: "replaced", server: BLOG, previous: SHOP, up: { ms: 90_500, atLeast: true } }),
  stopped(1, { from: NOON - HOUR, restarts: 2, port: 5432, server: { project: "shop", container: "shop-db-1" } }),
  started(0, { server: {} })
];

test("a CSV file has one line for each entry, the oldest first, and leaves empty what is not known", () => {
  assert.deepEqual(logFile(log, "csv").split("\r\n"), [
    '"time","from","event","restarts","port","project","program","container","up_seconds","up_at_least","replaced_project","replaced_program","replaced_container"',
    '"2026-06-16T17:30:00+05:30",,"started",,3000,,,,,,,,',
    '"2026-06-16T17:30:00+05:30","2026-06-16T16:30:00+05:30","stopped",2,5432,"shop",,"shop-db-1",10800,false,,,',
    '"2026-06-16T17:30:00+05:30",,"replaced",,3000,"blog","Vite",,91,true,"shop","Next.js",',
    ""
  ]);
});

test("a JSON file has the same entries under the same names", () => {
  assert.deepEqual(JSON.parse(logFile(log, "json")), [
    { time: "2026-06-16T17:30:00+05:30", event: "started", port: 3000 },
    {
      time: "2026-06-16T17:30:00+05:30", from: "2026-06-16T16:30:00+05:30", event: "stopped", restarts: 2, port: 5432,
      project: "shop", container: "shop-db-1", up_seconds: 10800, up_at_least: false
    },
    {
      time: "2026-06-16T17:30:00+05:30", event: "replaced", port: 3000, project: "blog", program: "Vite",
      up_seconds: 91, up_at_least: true, replaced_project: "shop", replaced_program: "Next.js"
    }
  ]);
});

test("no name in a CSV file can run as a formula, end its cell or begin a line", () => {
  for (const [name, expected] of [
    ["shop", '"shop"'], ["", '""'], [undefined, ""], [3000, "3000"], [false, "false"], [-5, "-5"],
    ["shop, blog", '"shop, blog"'], ['a "b" c', '"a ""b"" c"'], ["a\r\nb", '"a\r\nb"'],
    ["=1+1", `"'=1+1"`], ["+1", `"'+1"`], ["-1", `"'-1"`], ["@SUM(A1)", `"'@SUM(A1)"`], ["  =1", `"'  =1"`],
    ["\t=1", `"'\t=1"`], ["\rx", `"'\rx"`], ["\nx", `"'\nx"`], ["\uff1d1", `"'\uff1d1"`], ["\uff0b1", `"'\uff0b1"`],
    ["\uff0d1", `"'\uff0d1"`], ["\uff201", `"'\uff201"`], ['=HYPERLINK("http://x.invalid")', `"'=HYPERLINK(""http://x.invalid"")"`],
    ["a=b", '"a=b"'], ["shop-web", '"shop-web"'], ["a;b", '"a;b"'],
    // Where lists are separated by semicolons, each of them begins a new cell, also within quotes.
    ["x;=1+1;", `"x;'=1+1;"`], ["x; -1;\uff1d2", `"x;' -1;'\uff1d2"`], ["x\n=1", `"x\n'=1"`],
    // A quote begins one there, too, and disappears.
    ['"=1+1', `"'""=1+1"`], ['x;"=1+1;', `"x;'""=1+1;"`], ['x;" "@y', `"x;'"" ""@y"`], ['x;"y";z', '"x;""y"";z"']
  ]) assert.equal(csvCell(name), expected);
});

/** A window with the harbour in an editor tab. Every frame comes a second after the last one. */
function openWindow(t, options) {
  const host = openHost({ uptime: 86_400, ...options });
  t.after(host.deactivate);
  host.now = NOON;
  host.command("harbour.show");
  const [{ messages, webview }] = host.panels;
  return Object.assign(host, {
    messages, send: (message) => webview.send(message),
    see(...conns) {
      host.publish(...conns);
      host.now += 1000;
      host.uptime += 1;
    },
    /** What a view was told last about this. */
    last: (type, from = messages) => from.findLast((message) => message.type === type)
  });
}

const shop = (extra) => listener({ pid: 100, framework: "Next.js", project: "shop", project_root: "/work/shop", ...extra });
const steady = listenerAt(9000, { pid: 9, process: "steady" });
const kinds = ({ entries }) => entries.map(({ kind, port }) => `${kind} ${port}`);

test("every view gets the log when something happens, and one that opens later gets it too", (t) => {
  const host = openWindow(t);
  host.see(steady);
  host.see(steady);
  assert.deepEqual(host.messages.map(({ type }) => type), ["snapshot", "snapshot"], "without an entry there is nothing to tell");

  host.see(steady, shop());
  assert.deepEqual(host.messages.slice(2).map(({ type }) => type), ["log", "chimes", "snapshot"]);
  assert.deepEqual(host.last("log").entries, [{ id: 0, kind: "started", port: 3000, server: SHOP, at: NOON + 2000 }]);
  assert.deepEqual(host.last("chimes").chimes, [{ port: 3000, opening: true }]);
  host.see(steady);
  host.see(steady);
  assert.deepEqual(kinds(host.last("log")), ["stopped 3000", "started 3000"]);
  assert.deepEqual(host.last("chimes").chimes, [{ port: 3000, opening: false }]);

  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  view.webview.send({ type: "ready" });
  assert.deepEqual(view.messages.map(({ type }) => type), ["log", "snapshot"]);
  assert.deepEqual(view.messages[0], host.last("log"));
});

test("a view that closes leaves the log, and what happened until it opens again is told as a span", (t) => {
  const host = openWindow(t);
  host.see(steady, shop());
  host.panels[0].dispose();
  host.now += HOUR;
  host.uptime += 3600;
  host.command("harbour.show");
  host.see(steady);
  host.see(steady);
  const view = host.panels[1];
  view.webview.send({ type: "ready" });
  assert.deepEqual(host.last("log", view.messages).entries, [
    { id: 0, kind: "stopped", port: 3000, server: SHOP, at: NOON + HOUR + 1000, from: NOON, up: { ms: 0, atLeast: true } }
  ]);
  assert.equal(host.last("chimes", view.messages), undefined, "nobody heard it when it happened");
});

test("a cleared log is empty in every view, and what comes next has an entry of its own", (t) => {
  const host = openWindow(t);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.see(steady);
  host.see(steady, shop());
  host.send({ type: "clearLog" });
  for (const { messages } of [host, view]) assert.deepEqual(messages.at(-1), { type: "log", entries: [] });
  host.see(steady, shop({ framework: "Vite" }));
  assert.deepEqual(host.last("log").entries, [], "an entry that is gone cannot be put right");
  for (let i = 0; i < 2; i++) host.see(steady);
  assert.deepEqual(kinds(host.last("log")), ["stopped 3000"]);
});

test("nothing but names, ports and times gets into the log, a message about it or a file", async (t) => {
  const secret = "s3cr3t";
  const poisoned = {
    pid: 100, process: "node", framework: "Next.js", project: "shop", project_root: `/work/${secret}`, user: secret, local: "*:3000",
    remote: `${secret}:443`, service: secret, state: "LISTEN", command: `node --token=${secret}`, cwd: `/${secret}`,
    forward: { kind: "ssh", target_port: 80, host: secret }
  };
  const container = { id: secret, image: secret, labels: secret, command: secret };
  const host = openWindow(t, {
    settings: { docker: true }, save: () => "/home/dev/log.json",
    docker: ([command]) => (command === "ps" ? JSON.stringify({
      ...container, name: "db", state: "running", status: secret, ports: "0.0.0.0:5432->5432/tcp", project: "shop", service: secret
    }) : "")
  });
  host.see(steady);
  host.see(steady, listener(poisoned), listenerAt(5432, { ...poisoned, local: "*:5432", pid: 900, container_engine: "docker" }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  host.see(steady, listenerAt(3000, { pid: 200, process: "nginx" }));
  host.see(steady, listenerAt(3000, { pid: 200, process: "nginx" }));
  await host.command("harbour.exportLog");
  const told = host.messages.filter(({ type }) => ["log", "chimes", "watches"].includes(type));
  assert.ok(told.length >= 3);
  assert.equal(host.files.length, 1);
  for (const text of [JSON.stringify(told), host.files[0].text]) {
    assert.match(text, /shop/);
    assert.ok(!text.includes(secret), text);
  }
});

/** Frames that make three entries: a shop starts, then something beside it starts and stops. */
const RAN = [
  [steady], [steady], [steady, shop()], [steady, shop(), listenerAt(5173, { pid: 200, process: "vite" })], [steady, shop()], [steady, shop()]
];

test("the palette exports the whole log, and a view what its filter shows", async (t) => {
  let file = "/home/dev/log.csv";
  const host = openWindow(t, { save: () => file });
  for (const conns of RAN) host.see(...conns);

  await host.command("harbour.exportLog");
  const [{ defaultUri, filters }] = host.saves;
  assert.match(defaultUri.fsPath.replaceAll("\\", "/"), /^\/home\/dev\/port-harbour-log-\d{4}-\d\d-\d\d\.csv$/);
  assert.deepEqual(filters, { CSV: ["csv"], JSON: ["json"] });
  assert.equal(host.files[0].path, file);
  assert.equal(host.files[0].text.split("\r\n").length, 1 + 3 + 1);
  assert.deepEqual(host.notices.at(-1), ["status", "Exported 3 entries"]);

  file = "/home/dev/LOG.JSON";
  host.send({ type: "exportLog", scope: "Stopped", query: " 5173 " });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(JSON.parse(host.files[1].text).map(({ event, port }) => [event, port]), [["stopped", 5173]]);
  assert.deepEqual(host.notices.at(-1), ["status", "Exported 1 entry"]);
  assert.ok(host.panels[0].revealed, "the dialog had the keyboard, and the view gets it back");
});

test("an export that nobody finishes or that fails leaves no file and says why", async (t) => {
  const empty = openWindow(t);
  await empty.command("harbour.exportLog");
  assert.deepEqual([empty.notices, empty.saves], [[["info", "The log is empty."]], []]);

  const dismissed = openWindow(t);
  for (const conns of RAN) dismissed.see(...conns);
  await dismissed.command("harbour.exportLog");
  assert.deepEqual([dismissed.saves.length, dismissed.files, dismissed.notices], [1, [], []]);
  for (const message of [{ scope: "Replaced", query: "" }, { scope: "All", query: "nowhere" }]) {
    dismissed.send({ type: "exportLog", ...message });
    assert.deepEqual(dismissed.notices.pop(), ["info", "No entry of the log matches the filter."]);
  }
  assert.equal(dismissed.saves.length, 1);

  const full = openWindow(t, { save: () => "/full/log.csv", write: () => { throw new Error("no space left on device"); } });
  for (const conns of RAN) full.see(...conns);
  await full.command("harbour.exportLog");
  assert.deepEqual([full.files, full.notices], [[], [["error", "Export failed: no space left on device"]]]);
});

test("a view can only ask for a filter, never for a place or for what gets into the file", async (t) => {
  const host = openWindow(t, { save: () => "/home/dev/log.csv" });
  for (const conns of RAN) host.see(...conns);
  for (const message of [{ scope: "constructor", query: { toString: () => "x" } }, {}, { path: "/etc/passwd", entries: [{}], format: "sh" }]) {
    host.send({ type: "exportLog", ...message });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const { path, text } = host.files.pop();
    assert.equal(path, "/home/dev/log.csv");
    assert.equal(text.split("\r\n").length, 1 + 3 + 1);
  }
});
