// The ports that the projects of a window expect, in the inspector.
import assert from "node:assert/strict";
import test from "node:test";
import { listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { loadWebview } from "./webview.mjs";

let loaded;
/** Loaded by the first test that needs it. */
const inspector = () => loaded ??= loadWebview(`
  export { HelpDialog } from "./HelpDialog";
  export { ExpectedList } from "./inspector/ExpectedList";
  export { SelectedBerth } from "./inspector/SelectedBerth";
  export { SelectedSocket } from "./inspector/SelectedSocket";
  export { SettingsTab } from "./inspector/SettingsTab";
  export { SocketsTab } from "./inspector/SocketsTab";
  export { readAudioSettings, readSceneSettings } from "./settings";
  export { chosenAt, connKey } from "./types";
`);

const refOf = ({ proto, ipv6, local, remote, pid, process, user }) => ({ proto, ipv6, local, remote, pid, process, user });
const web = listenerAt(3000, { pid: 30, framework: "Vite", project: "shop", project_root: "/srv/shop" });
const other = listenerAt(4000, { pid: 40, framework: "Next.js", project: "blog", project_root: "/srv/blog" });
const database = listenerAt(5432, { pid: 50, process: "postgres", framework: "PostgreSQL" });
const conns = [web, other, database];
const EXPECTED = [
  { port: 3000, label: "Web app", now: { is: "up", by: { program: "Vite", project: "shop" }, row: refOf(web) } },
  { port: 4000, label: "API", now: { is: "taken", by: { program: "Next.js", project: "blog" }, row: refOf(other) }, free: 4001 },
  { port: 5432, label: "", now: { is: "unclear", by: { program: "PostgreSQL" }, row: refOf(database) } },
  { port: 6379, label: "Cache", now: { is: "missing" } }
];

/** The Ports tab, as text with spaces between its parts. */
function tab({ rows = conns, ...props } = {}) {
  const { SocketsTab, createElement, renderToStaticMarkup } = inspector();
  const html = renderToStaticMarkup(createElement(SocketsTab, {
    snapshot: { ts: 1, conns: rows }, containers: [], selected: null, expected: EXPECTED, filterText: "", setFilterText() {}, onSelect() {}, ...props
  }));
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** The lines of the list, as buttons with their words. */
function list(expected, props) {
  const { ExpectedList, buttons, text } = inspector();
  return buttons(ExpectedList({ expected, conns, selectedKey: null, onSelect() {}, ...props }))
    .map((button) => ({ button, text: text(button) }));
}

test("the ports begin with what is expected, and say of each port who listens there", () => {
  const shown = tab();
  const rows = [
    "1 of 4 expected are up, 1 may be", "Start missing…", "4000 API Taken By Next.js · blog 4001 is free", "5432 PostgreSQL listens",
    "6379 Cache Missing Nothing listens",
    "3 ports shop 3000 Web app · Vite · shop Idle Localhost", "blog 4000 Next.js · blog Taken Idle · Localhost",
    "Without a project 5432 PostgreSQL Idle Localhost"
  ];
  assert.ok(shown.includes(rows.join(" ")), shown);
  assert.doesNotMatch(tab({ expected: [] }), /expected/i);
});

test("a server of which nobody can tell whose it is does not pass for the one that a project expects", async (t) => {
  const rows = [{ ...database, clients: 2 }];
  const expected = [{ ...EXPECTED[2], label: "Main database", folder: "shop" }];
  const shown = "1 of 1 expected may be up 5432 Main database · shop PostgreSQL listens 1 port 5432 PostgreSQL 2 clients Localhost";
  assert.ok(tab({ rows, expected }).endsWith(shown), tab({ rows, expected }));
  assert.match(tab({ rows, expected, filterText: "main" }), /5432 Main database · shop PostgreSQL listens 0 ports No matching ports$/);
  assert.equal(inspector().find(list(expected, { conns: rows })[0].button, "svg").length, 0, "its sign would say that all is well");
  const { press, details } = await openInspector(t, rows, expected);
  await press("5432PostgreSQL2 clientsLocalhost");
  assert.match(details(), /^5432PostgreSQL2 clients.*expectedMain database · shop/);
});

test("a server that one scan has missed is not called idle, and where else it could go is still told", () => {
  const shown = tab({ rows: [other] });
  assert.match(shown, /3000 Web app Listening 4000 API Taken/);
  assert.match(shown, /5432 PostgreSQL listens 6379/);
  const { SelectedBerth, labels, text } = inspector();
  const gone = SelectedBerth({ entry: EXPECTED[1], expected: EXPECTED, onClear() {} });
  assert.match(text(gone), /^4000APITakenTaken by Next\.js · blog\./);
  assert.deepEqual(labels(gone), ["Copy free port 4001", "Open setting", "Back to list"]);
});

test("before anybody knows who listens, the list says that and counts nothing", () => {
  assert.match(tab({ expected: [{ port: 3000, label: "Web app" }] }), /1 expected port 3000 Web app Not known right now/);
});

test("two folders that expect one port have an entry each", () => {
  const both = [{ port: 3000, label: "Blog", folder: "blog", now: { is: "missing" } }, { port: 3000, label: "", folder: "shop", now: { is: "missing" } }];
  assert.deepEqual(list(both).map(({ text }) => text), ["3000Blog · blogMissingNothing listens", "3000shopMissingNothing listens"]);
});

test("a state is told by a word beside its sign, never by a colour alone", () => {
  const { find, text } = inspector();
  const low = { port: 80, label: "Web", now: { is: "missing" } };
  const rows = list([...EXPECTED.filter(({ now }) => now.is !== "unclear"), low]);
  assert.deepEqual(rows.map(({ button }) => {
    assert.equal(find(button, "svg").length, 1);
    return find(button, "span").filter(({ props }) => props.className === "state").map(text);
  }), [["Idle"], ["Taken"], ["Missing"], ["Missing"]]);
});

test("the filter narrows the list, and every other scope leaves it out", async (t) => {
  for (const [filterText, ...ports] of [["", 4000, 5432, 6379], ["cache", 6379], ["next.js", 4000], ["blog", 4000], ["taken", 4000],
    ["nothing", 6379], ["missing", 6379], ["63", 6379], ["54", 5432], ["api", 4000], ["mail"]]) {
    const shown = /1 of 4 expected are up, 1 may be (.*?) \d+ ports?\b/.exec(tab({ filterText }))?.[1] ?? "";
    assert.deepEqual([...shown.matchAll(/ (\d{4}) (?!is free)/g)].map(([, port]) => Number(port)), ports, filterText);
  }
  const expected = [{ ...EXPECTED[0], folder: "storefront" }, ...EXPECTED.slice(1)];
  const page = await openInspector(t, conns, expected);
  for (const scope of ["Network", "Forwards", "Connected", "Idle", "Leftover"]) {
    await page.press(scope);
    assert.doesNotMatch(textOf(page.panel), /expected are up|expected ports?/, scope);
  }
  for (const filterText of ["web app", "storefront"]) {
    const shown = tab({ expected, filterText });
    assert.doesNotMatch(shown, /expected are up|expected ports?/);
    assert.match(shown, /1 port shop 3000 Web app · Vite · shop Idle Localhost$/);
  }
  assert.match(tab({ filterText: "cache" }), /1 of 4 expected are up/, "a filter does not change how many are there");
  assert.match(tab({ filterText: "taken" }), /4000 API Taken .* 1 port blog 4000 Next\.js · blog Taken Idle · Localhost$/);
  const starts = [["starting", "coming"], ["late", "silent"]].map(([word, is], i) => [word, { ...EXPECTED[3], port: 6379 + i, start: { is } }]);
  for (const [word, { port }] of starts) {
    assert.match(tab({ expected: starts.map(([, entry]) => entry), filterText: word }), new RegExp(`Start missing… ${port} Cache ${word} `, "i"));
  }
  assert.match(tab({ expected: starts.map(([, entry]) => entry), filterText: "missing" }), /Start missing… 6380 Cache Late /, "it counts as one");
  // Nor does anybody who looks for a project called "client" want everybody who has some.
  assert.match(tab({ rows: conns.map((conn) => ({ ...conn, clients: 2 })), filterText: "client" }), /0 ports No matching ports$/);
});

test("an entry chooses its port, whoever comes and goes there, and shows whom that is by now", () => {
  const { connKey } = inspector();
  const chosen = [];
  const entries = list([...EXPECTED, { ...EXPECTED[3], folder: "blog" }], { onSelect: (key) => chosen.push(key), selectedKey: connKey(other) });
  for (const { button } of entries) button.props.onClick();
  assert.deepEqual(chosen, ["expected:3000", "expected:4000", "expected:5432", "expected:6379", "expected:6379:blog"]);
  assert.deepEqual(entries.map(({ button }) => button.props["aria-pressed"]), [false, true, false, false, false]);
  assert.ok(entries.every(({ button }) => button.props["data-anchor"]), "the keyboard comes back to it");
  assert.deepEqual(list(EXPECTED, { selectedKey: "expected:6379" }).map(({ button }) => button.props["aria-pressed"]), [false, false, false, true]);
});

test("what is chosen is a listener, or the berth that waits for one", () => {
  const { chosenAt, connKey } = inspector();
  /** What is chosen, after checking that the picture knows it by its key. */
  const at = (key, rows = conns, expected = EXPECTED) => {
    const { key: shown, conn, berth } = chosenAt(key, rows, expected);
    if (conn) assert.equal(shown, connKey(conn));
    else if (berth) assert.equal(shown, `expected:${berth.port}`);
    return conn ?? berth?.port;
  };
  assert.equal(at(connKey(web)), web);
  assert.equal(at("expected:6379"), 6379);
  const cache = listenerAt(6379, { process: "redis" });
  assert.equal(at("expected:6379", [...conns, cache]), cache, "its server has come");
  assert.equal(at("expected:3000"), web);
  const stranger = { ...web, pid: 31, local: "[::1]:3000", ipv6: true };
  assert.equal(at("expected:3000", [stranger, web]), web, "the one that is told of");
  assert.equal(at("expected:3000", [stranger]), 3000, "and nobody else, while a scan has missed it");
  assert.equal(at("expected:3000", [stranger, web], [{ port: 3000, label: "" }]), stranger, "anybody, as long as nobody tells of one");
  assert.equal(at("expected:6379", [...conns, cache], [{ port: 6379, label: "", now: { is: "missing" } }]), cache);
  assert.equal(at("expected:6379", [listenerAt(6379, { proto: "UDP" })]), 6379);
  for (const key of [null, "expected:1234", "expected:", "gone"]) assert.equal(at(key), undefined, String(key));

  const both = [{ ...EXPECTED[0], folder: "blog" }, { ...EXPECTED[0], folder: "shop", now: { ...EXPECTED[0].now, row: refOf(stranger) } }];
  for (const [folder, server] of [[":blog", web], [":shop", stranger], ["", web]]) {
    assert.equal(at(`expected:3000${folder}`, [web, stranger], both), server, folder);
    assert.equal(at(`expected:3000${folder}`, [], both), 3000, folder);
  }
});

test("the details of an empty berth say what is expected, offer to start it, and nothing that would act on a process", () => {
  const { SelectedBerth, buttons, find, labels, posted, text } = inspector();
  const expected = [
    { port: 6379, label: "Cache", folder: "shop", now: { is: "missing" } },
    { port: 6379, label: "Sessions", folder: "blog", now: { is: "missing" } }
  ];
  const details = SelectedBerth({ entry: expected[0], expected: [...EXPECTED.slice(0, 3), ...expected], onClear() {} });
  assert.deepEqual(find(details, "h2").map(text), ["6379"]);
  const [name, state, shop, blog] = find(details, "p");
  assert.equal(text(name), "Cache · shop");
  assert.equal(text(state), "Missing");
  assert.equal(find(state, "svg").length, 1);
  assert.match(text(shop), /^Cache · shop: Nothing listens\./);
  assert.match(text(blog), /^Sessions · blog: Nothing listens\./);
  assert.deepEqual(labels(details), ["Start…", "Start…", "Open setting", "Back to list"]);
  posted.length = 0;
  buttons(details)[2].props.onClick();
  assert.deepEqual(posted, [{ type: "openExpected" }]);
  const untold = { port: 6379, label: "Cache" };
  const unknown = text(SelectedBerth({ entry: untold, expected: [untold], onClear() {} }));
  assert.match(unknown, /Not known right now\./);
  assert.doesNotMatch(unknown, /Nothing listens|start/i, "without a scan, nobody knows whether it has to be started");
  // Its row has gone from the last scan, but one that misses a server does not count yet.
  const going = text(SelectedBerth({ entry: EXPECTED[0], expected: EXPECTED, onClear() {} }));
  assert.match(going, /Listening\./);
  assert.doesNotMatch(going, /start/i);
});

test("the details of whoever has taken a port offer what may be done with that server, and the free port", () => {
  const { SelectedSocket, buttons, labels, posted, text } = inspector();
  const details = (conn, expected = EXPECTED) => SelectedSocket({ conn, conns: [conn], expected, onClear() {} });
  assert.match(text(details(other)), /Taken: API is expected here\. 4001 is free\./);
  assert.deepEqual(labels(details(other)), ["Open in browser", "Copy address", "Open project folder", "Open terminal", "Watch port",
    "Copy free port 4001", "Mark as forward", "Stop process", "Back to list"]);
  posted.length = 0;
  buttons(details(other)).find((button) => text(button) === "Copy free port 4001").props.onClick();
  assert.deepEqual(posted, [{ type: "copyFree", port: 4000 }]);

  const forward = { ...other, forward: { kind: "ssh", target_port: 80 } };
  const kept = SelectedSocket({ conn: forward, conns: [forward], expected: [{ ...EXPECTED[1], now: { ...EXPECTED[1].now, row: refOf(forward) } }], onClear() {} });
  assert.ok(!labels(kept).includes("Stop process"), "whoever owns a forward is never offered to be stopped");

  assert.match(text(details(web)), /expectedWeb app/);
  assert.doesNotMatch(text(details(web)), /Taken/);
  assert.doesNotMatch(text(details(web, [])), /expected/);
  assert.doesNotMatch(text(details(listenerAt(4000, { proto: "UDP" }))), /Taken|expected/);
  const unfound = EXPECTED.map(({ free, ...port }) => port);
  assert.doesNotMatch(text(details(other, unfound)), /free/);
});

/** The page with its inspector, as the host fills it. */
async function openInspector(t, rows, expected) {
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true });
  const one = (selector) => page.all(selector)[0];
  const messages = (rows, expected) => [
    { type: "snapshot", data: { ts: 1, scan_ms: 1, listening_only: true, conns: rows } }, { type: "expected", ports: expected }
  ];
  /** What a scan has found. The page can draw the rows before it hears of the ports. */
  const tell = async (rows, expected) => { for (const message of messages(rows, expected)) await page.say(message); };
  const tellAtOnce = (rows, expected) => page.say(...messages(rows, expected));
  await tell(rows, expected);
  return {
    ...page, tell, tellAtOnce,
    panel: one(".tab-panel"),
    details: () => textOf(one(".selected-socket") ?? { children: [] }),
    /** The entries of the list, by the start of what they say. */
    entry: (words) => page.all("button").find((button) => button.getAttribute("aria-pressed") && textOf(button).startsWith(words)),
    /** What has the keyboard: a control by its words, or the details as a whole. */
    keyboard() {
      const { activeElement } = page.document;
      return activeElement === one(".selected-socket") ? "details" : textOf(activeElement);
    }
  };
}

test("the page shows what the host tells of the ports, and whoever has taken one gets the free port copied", async (t) => {
  const { press, details, panel, posted, tell } = await openInspector(t, conns, EXPECTED);
  assert.match(textOf(panel), /1 of 4 expected are up, 1 may beStart missing…4000APITakenBy Next\.js · blog4001 is free/);
  await press("4000APITakenBy Next.js · blog4001 is free");
  assert.match(details(), /Taken: API is expected here\. 4001 is free\./);
  posted.length = 0;
  await press("Copy free port 4001");
  assert.deepEqual(posted.map((message) => ({ ...message })), [{ type: "copyFree", port: 4000 }]);
  await press("6379CacheMissingNothing listens");
  assert.match(details(), /Nothing listens\..*Start…/);
  await tell(conns, []);
  assert.equal(details(), "", "nobody expects that port any more");
  assert.doesNotMatch(textOf(panel), /expected/i);
});

test("of two folders that expect one port, each leads to its own server", async (t) => {
  const twin = { ...web, pid: 31, local: "[::1]:3000", ipv6: true, project: "blog", project_root: "/srv/blog" };
  const both = [web, twin].map((row, i) => (
    { port: 3000, label: "Web", folder: ["shop", "blog"][i], now: { is: "up", by: { program: "Vite" }, row: refOf(row) } }));
  const { press, details, entry, tell, panel } = await openInspector(t, [web, twin], both);
  for (const [folder, pid] of [["blog", 31], ["shop", 30]]) {
    await press(`3000Web · Vite · ${folder}IdleLocalhost`);
    assert.match(details(), new RegExp(`pid${pid}process`), folder);
    assert.deepEqual(["blog", "shop"].filter((name) => entry(`3000Web · Vite · ${name}`).getAttribute("aria-pressed") === "true"), [folder]);
  }
  await press("3000Web · Vite · blogIdleLocalhost");
  // One scan has missed it, which the host leaves open.
  await tell([web], both);
  assert.match(details(), /Listening\./);
  assert.doesNotMatch(details(), /pid|Stop process/, "nobody else is shown in its place");
  const missed = entry("3000Web · blogListening");
  assert.equal(missed.getAttribute("aria-pressed"), "true");
  assert.ok(textOf(panel).indexOf(textOf(missed)) < textOf(panel).indexOf("1 port"));
  const again = { ...twin, pid: 32 };
  await tell([web, again], [both[0], { ...both[1], now: { ...both[1].now, row: refOf(again) } }]);
  assert.match(details(), /pid32process/, "it was started again");

  const [shop, blog] = both;
  await tell([web], [shop, { ...blog, now: { ...shop.now, is: "taken" } }].reverse());
  await press("3000Web · Vite · shopTakenIdle · Localhost");
  await tell([], [shop, { ...blog, now: { ...shop.now, is: "taken" } }].reverse());
  assert.match(details(), /Listening\./);
  assert.doesNotMatch(details(), /Taken by/, "that is said of the other folder");
});

test("the list scrolls up to the details of a choice, and stays where it is while servers come and go", async (t) => {
  const { press, panel, tell } = await openInspector(t, conns, EXPECTED);
  const missing = [{ ...EXPECTED[0], now: { is: "missing" } }, ...EXPECTED.slice(1)];
  const again = { ...web, pid: 33 };
  for (let i = 0; i < 2; i++) {
    panel.scrollTop = 300;
    await press("3000Web app · Vite · shopIdleLocalhost");
    assert.equal(panel.scrollTop, 0, i ? "the same again" : "another one");
  }
  panel.scrollTop = 200;
  await tell(conns.slice(1), missing);
  await tell([again, ...conns.slice(1)], [{ ...EXPECTED[0], now: { ...EXPECTED[0].now, row: refOf(again) } }, ...EXPECTED.slice(1)]);
  assert.equal(panel.scrollTop, 200);
});

test("the keyboard goes back to the entry that it came from, unless something else was chosen since", async (t) => {
  const both = ["blog", "shop"].map((folder) => ({ port: 3000, label: "Web", folder, now: { is: "missing" } }));
  const { press, keyboard, say, entry } = await openInspector(t, [database], both);
  for (const folder of ["blog", "shop"]) {
    await press(`3000Web · ${folder}MissingNothing listens`);
    assert.equal(keyboard(), "details");
    await press("Back to list");
    assert.equal(keyboard(), `3000Web · ${folder}MissingNothing listens`);
  }
  await press("3000Web · blogMissingNothing listens");
  await say({ type: "show", row: database });
  await press("Back to list");
  assert.equal(keyboard(), textOf(entry("5432PostgreSQL")));
});

test("the keyboard stays at its port while others join the list and leave it", async (t) => {
  const { tell, entry, keyboard } = await openInspector(t, [], [EXPECTED[3]]);
  entry("6379").focus();
  await tell([], [{ port: 3000, label: "Web app", now: { is: "missing" } }, EXPECTED[3]]);
  assert.match(keyboard(), /^6379/);
  await tell([], [EXPECTED[3]]);
  assert.match(keyboard(), /^6379/);
});

test("the keyboard stays at its port when servers start there, start again and end", async (t) => {
  const cache = EXPECTED[3];
  const [blog, shop] = ["blog", "shop"].map((folder) => ({ ...cache, folder }));
  const redis = listenerAt(6379, { process: "redis" });
  const again = { ...redis, pid: 63 };
  const twin = { ...redis, pid: 64, local: "[::1]:6379", ipv6: true };
  const held = (is, entry, row = redis) => ({ ...entry, now: { is, by: { program: "redis" }, row: refOf(row) } });
  const [EMPTY, OWN, OTHER] = ["6379CacheMissingNothing listens", "6379Cache · redisIdleLocalhost", "6379redisTakenIdle · Localhost"];
  const emptyIn = (folder) => `6379Cache · ${folder}MissingNothing listens`;
  // What listens, what the host says of the ports, and where the keyboard is
  for (const [what, first, ...next] of [
    ["a server", [[], [cache], EMPTY], [[redis], [held("up", cache)], OWN], [[again], [held("up", cache, again)], OWN], [[], [cache], EMPTY]],
    ["that of one folder", [[], [blog, shop], emptyIn("blog")], [[redis], [held("up", blog), held("taken", shop)], "6379Cache · redisTakenIdle · Localhost"],
      [[], [blog, shop], emptyIn("blog")]],
    ["that of the other", [[], [blog, shop], emptyIn("shop")], [[redis], [held("taken", blog), held("up", shop)], "6379Cache · redisTakenIdle · Localhost"],
      [[], [blog, shop], emptyIn("shop")]],
    ["one for both", [[], [blog, shop], emptyIn("shop")], [[redis], [held("up", blog), held("up", shop)], OWN]],
    ["one at two addresses", [[], [cache], EMPTY], [[redis, twin], [held("up", cache)], OWN]],
    ["one beside a stranger", [[redis, twin], [held("up", cache)], OWN], [[twin], [held("taken", cache, twin)], "6379CacheTakenBy redis"]],
    ["a stranger", [[redis], [held("taken", cache)], OTHER], [[again], [held("taken", cache, again)], OTHER], [[], [cache], EMPTY]],
    ["one that has taken it from two folders", [[redis], [held("taken", blog), held("taken", shop)], OTHER], [[], [blog, shop], emptyIn("shop")]]
  ]) for (const way of ["tell", "tellAtOnce"]) {
    const { entry, [way]: tell, keyboard } = await openInspector(t, first[0], first[1]);
    entry(first[2]).focus();
    for (const [rows, expected, there] of next) {
      await tell(rows, expected);
      assert.equal(keyboard(), there, `${what}, ${way}`);
    }
  }
});

test("the keyboard stays with the details when what it was on has gone from them", async (t) => {
  const [, taken, , cache] = EXPECTED;
  const { free, ...unfound } = taken;
  const redis = listenerAt(6379, { process: "redis" });
  const next = { ...other, pid: 41 };
  for (const [what, control, port, rows, expected] of [
    ["another server has taken its place", "Stop process", 4000, [next], [{ ...taken, now: { ...taken.now, row: refOf(next) } }]],
    ["its server has ended", "Stop process", 4000, [], [{ port: 4000, label: "API", now: { is: "missing" } }]],
    ["somebody has come to the free port", "Copy free port 4001", 4000, [other], [unfound]],
    ["a server has come", "Back to list", 6379, [other, redis], [{ ...cache, now: { is: "unclear", by: { program: "redis" }, row: refOf(redis) } }]]
  ]) {
    for (const way of ["tell", "tellAtOnce"]) {
      const { entry, press, all, [way]: tell, keyboard, document } = await openInspector(t, [other], [taken, cache]);
      await press(textOf(entry(String(port))));
      all("button").find((button) => textOf(button) === control).focus();
      assert.equal(textOf(document.activeElement), control);
      await tell(rows, expected);
      assert.equal(keyboard(), "details", `${what}, ${way}`);
    }
  }
});

test("the keyboard stays on what is harmless when the server behind it starts again", async (t) => {
  const { press, all, tellAtOnce, keyboard, details } = await openInspector(t, conns, EXPECTED);
  await press("3000Web app · Vite · shopIdleLocalhost");
  all("button").find((button) => textOf(button) === "Open in browser").focus();
  const again = { ...web, pid: 34 };
  await tellAtOnce([again, ...conns.slice(1)], [{ ...EXPECTED[0], now: { ...EXPECTED[0].now, row: refOf(again) } }, ...EXPECTED.slice(1)]);
  assert.match(details(), /pid34process/);
  assert.equal(keyboard(), "Open in browser");
});

test("the settings lead to the suggestions and to the setting", () => {
  const { SettingsTab, buttons, posted, readAudioSettings, readSceneSettings, text } = inspector();
  globalThis.document = { body: { classList: { contains: () => false } } };
  const settings = SettingsTab({ sceneSettings: readSceneSettings(null), audioSettings: readAudioSettings(null), onSceneChange() {}, onAudioChange() {} });
  delete globalThis.document;
  posted.length = 0;
  for (const words of [/suggest/i, /^open setting$/i]) buttons(settings).find((button) => words.test(text(button))).props.onClick();
  assert.deepEqual(posted, [{ type: "suggestPorts" }, { type: "openExpected" }]);
});

test("the help says what an empty berth is, and what the word on a vessel means", () => {
  const { HelpDialog, createElement, text } = inspector();
  const help = text(createElement(HelpDialog, { onClose() {} }));
  assert.match(help, /Empty berth: a port that this project expects/);
  assert.match(help, /TAKEN/);
  assert.match(help, /Suggest Expected Ports/);
});
