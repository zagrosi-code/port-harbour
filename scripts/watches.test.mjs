import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { container, dockerWith, flush, frame, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";

process.env.TZ = "UTC";
const NOON = Date.UTC(2026, 5, 16, 12);
const LOOK = 5;

/**
 * A window without a view, with somebody at the keyboard who picks these ports from every list. `see` shows what listens
 * for so many seconds, in one look after another. `told` are the messages about watched ports.
 */
function openWindow(t, { pick, ports = [3000], ...options } = {}) {
  const host = openHost({
    uptime: 86_400, scan: () => ({ ...frame(...host.listening), ts: host.now }),
    pick: pick ?? ((items, { canPickMany } = {}) => {
      const wanted = items.filter(({ label }) => ports.includes(Number(label)));
      return canPickMany ? wanted : wanted[0];
    }),
    ...options
  });
  t.after(host.deactivate);
  return Object.assign(host, {
    now: NOON, listening: [],
    told: () => host.notices.filter(([kind]) => kind === "info").map(([, text]) => text),
    async see(seconds, ...conns) {
      host.listening = conns;
      for (let passed = 0; passed < seconds; passed += LOOK) {
        host.now += LOOK * 1000;
        host.uptime += LOOK;
        host.publish(...conns);
        await flush();
      }
    },
    /** The same, after a time in which nobody looked. */
    async miss(seconds) {
      host.now += seconds * 1000;
      host.uptime += seconds;
    }
  });
}

const shop = (extra) => listener({ pid: 100, framework: "Next.js", project: "shop", project_root: "/work/shop", started_at: NOON, ...extra });
const blog = (extra) => listener({ pid: 200, framework: "Vite", project: "blog", project_root: "/work/blog", started_at: NOON, ...extra });
const at = (port, make, extra) => make({ port, local: `127.0.0.1:${port}`, pid: port, ...extra });
const steady = listenerAt(9000, { pid: 9, process: "steady" });

/** A window that watches these servers, seen once. */
async function watching(t, servers, options = {}) {
  const host = openWindow(t, { ports: servers.map(({ port }) => port), ...options });
  host.listening = [steady, ...servers];
  for (const { port } of servers) {
    const before = host.picks.length;
    await host.command("harbour.watchPort");
    assert.equal(host.picks.length, before + 1, `port ${port} was not offered`);
  }
  host.notices.length = 0;
  await host.see(LOOK, steady, ...servers);
  return host;
}

test("a watched port that stops for good is told once, also without a view", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(60, steady, shop());
  assert.deepEqual(host.told(), []);
  await host.see(15, steady);
  assert.deepEqual(host.told(), [], "it may still come back");
  await host.see(LOOK, steady);
  assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:01."]);
  assert.deepEqual(host.offers.at(-1), ["Show Log", "End Watch"]);
  await host.see(3600, steady);
  assert.equal(host.told().length, 1);
  assert.equal(host.panels.length, 0);
});

test("a server that comes back, and another one that takes its place, are told", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(20, steady);
  await host.see(60, steady, shop({ pid: 101 }));
  assert.equal(host.told().length, 1, "after a message a port has to settle for a minute");
  await host.see(LOOK, steady, shop({ pid: 101 }));
  assert.equal(host.told()[1], "shop came back to port 3000 at 12:00.");
  assert.deepEqual(host.offers.at(-1), ["Show Listener", "End Watch"]);

  await host.see(3600, steady, shop({ pid: 101 }));
  await host.see(20, steady, blog());
  assert.equal(host.told()[2], "shop stopped listening on port 3000 at 13:01. blog listens there now.");
  assert.deepEqual(host.offers.at(-1), ["Show Listener", "End Watch"]);
  await host.see(3600, steady, blog());
  await host.see(20, steady);
  assert.equal(host.told()[3], "blog stopped listening on port 3000 at 14:01.");
  await host.see(3600, steady);
  await host.see(20, steady, blog({ pid: 201 }));
  assert.equal(host.told()[4], "blog started listening on port 3000 at 15:02, in place of shop.");
  await host.see(3600, steady, blog({ pid: 201 }));
  await host.see(20, steady, blog({ pid: 300, project: "docs", project_root: "/work/docs" }));
  assert.equal(host.told()[5], "docs started listening on port 3000 at 16:02, in place of shop.");
  assert.equal(host.told().length, 6);
});

test("a quick restart, another process, address or framework of the project is no news", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(LOOK, steady);
  await host.see(60, steady, shop({ pid: 101, started_at: NOON + 10_000 }));
  await host.see(60, steady, shop({ pid: 101, local: "*:3000", ipv6: true }));
  await host.see(60, steady, shop({ pid: 102, framework: "Express" }));
  assert.deepEqual(host.told(), []);
});

test("another app of the repository, or another copy of the project, is another server", async (t) => {
  const app = (project, extra) => shop({ project, ...extra });
  const host = await watching(t, [app("web")]);
  await host.see(20, steady, app("docs", { pid: 101 }));
  assert.deepEqual(host.told(), ["web stopped listening on port 3000 at 12:00. docs listens there now."]);

  const copy = shop({ pid: 101, project_root: "/work/shop-2" });
  const twice = await watching(t, [shop()]);
  await twice.see(20, steady, copy);
  assert.deepEqual(twice.told(), ["shop stopped listening on port 3000 at 12:00. Another shop listens there now."]);
  assert.match(twice.statusBarItem.tooltip, /3000 · shop · Now another Next\.js · shop$/);
  await twice.see(3600, steady, copy);
  await twice.see(20, steady);
  assert.equal(twice.told()[1], "Another shop stopped listening on port 3000 at 13:00.");
  await twice.see(3600, steady);
  await twice.see(20, steady, copy);
  assert.equal(twice.told()[2], "Another shop started listening on port 3000 at 14:00, in place of shop.");
});

test("a server that runs on under another name is still the one that is watched", async (t) => {
  // A package.json that cannot be read for a while leaves the name of the folder.
  const kept = {};
  const renamed = (extra) => shop({ project: "store", ...extra });
  const host = await watching(t, [shop()], { kept });
  await host.see(60, steady, renamed());
  assert.match(host.statusBarItem.tooltip, /3000 · shop · Listening$/);
  await host.see(60, steady, renamed({ pid: 101, started_at: NOON + 70_000 }));
  await host.see(60, steady, shop({ pid: 102, started_at: NOON + 130_000 }));
  host.deactivate();
  for (const server of [renamed({ pid: 103 }), shop({ pid: 104 })]) {
    const reloaded = openWindow(t, { kept });
    await reloaded.see(60, steady, server);
    assert.deepEqual([...host.told(), ...reloaded.told()], []);
    reloaded.deactivate();
  }

  // Whoever has taken its place can get another name, too, and keeps it after a reload.
  const taken = {};
  const other = (extra) => blog({ project: "journal", ...extra });
  const mine = await watching(t, [shop()], { kept: taken });
  await mine.see(20, steady, blog());
  await mine.see(120, steady, other());
  assert.deepEqual(mine.told(), ["shop stopped listening on port 3000 at 12:00. blog listens there now."]);
  assert.match(mine.statusBarItem.tooltip, /3000 · shop · Now Vite · journal$/);
  mine.deactivate();
  const reloaded = openWindow(t, { kept: taken });
  await reloaded.see(60, steady, other());
  assert.deepEqual(reloaded.told(), []);
});

test("a server that changes its name all the time leaves no endless list", async (t) => {
  const kept = {};
  const host = await watching(t, [shop()], { kept });
  for (let i = 0; i < 40; i++) await host.see(LOOK, steady, shop({ project: `shop ${i}` }));
  await host.see(60, steady, shop({ project: "shop 39" }));
  assert.deepEqual(host.told(), []);
  assert.ok(JSON.parse(kept["harbour.watches"]).watches[0].owners.length <= 10);
});

test("a server whose place somebody unknown has taken is told, also if the port was never seen empty", async (t) => {
  const address = { local: "*:3000", ipv6: true };
  const unknown = listener({ ...address, pid: null, process: "?", user: "?" });
  for (const gap of [0, LOOK]) {
    const host = await watching(t, [shop(address)]);
    await host.see(60, steady, shop(address));
    await host.see(gap, steady);
    await host.see(600, steady, unknown);
    assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:01. Another program listens there now."]);
  }
});

test("a message gives the time at which it happened, not that of a later change", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(20, steady);
  await host.see(65, steady, shop({ pid: 101 }));
  assert.equal(host.told().length, 2);
  // It goes at 12:01, somebody else has the port for a while, and then nobody.
  await host.see(100, steady, blog());
  await host.see(200, steady);
  assert.deepEqual(host.told().slice(2), ["shop stopped listening on port 3000 at 12:01."]);

  // For an hour the first of these listens, for the last seconds before 13:01 the next one, and then the last.
  for (const [first, next, last, expected] of [
    [shop(), undefined, blog(), "shop stopped listening on port 3000 at 13:00. blog listens there now."],
    [shop(), blog(), undefined, "shop stopped listening on port 3000 at 13:00."],
    [blog(), shop(), undefined, "blog stopped listening on port 3000 at 13:00."],
    [blog(), undefined, shop(), "shop came back to port 3000 at 13:01."],
    [undefined, blog(), shop(), "shop came back to port 3000 at 13:01."],
    [undefined, shop(), blog(), "blog started listening on port 3000 at 13:01, in place of shop."]
  ]) {
    const now = (server) => [steady, server].filter(Boolean);
    const moment = next ? LOOK : 2 * LOOK;
    const between = await watching(t, [shop()]);
    await between.see(3650 - moment, ...now(first));
    await between.see(moment, ...now(next));
    await between.see(20, ...now(last));
    assert.equal(between.told().at(-1), expected);
  }
});

test("a message waits a moment for what has not lasted yet, and leaves it out if it does not last", async (t) => {
  const servers = [3000, 3001].map((port) => at(port, shop));
  const host = await watching(t, servers);
  await host.see(2 * LOOK, steady, servers[1]);
  await host.see(2 * LOOK, steady);
  assert.deepEqual(host.told(), []);
  await host.see(60, steady, servers[1]);
  assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:00."]);
});

test("a port that keeps changing is told less and less often, and in the end how it is", async (t) => {
  const host = await watching(t, [shop()]);
  for (let i = 0; i < 60; i++) {
    await host.see(30, steady);
    await host.see(30, steady, shop({ pid: 1000 + i }));
  }
  assert.equal(host.told().length, 1, "for an hour nothing lasted a minute");
  for (let i = 0; i < 12; i++) {
    await host.see(300, steady);
    await host.see(300, steady, shop({ pid: 2000 + i }));
  }
  assert.ok(host.told().length <= 6, `${host.told().length} messages in three hours`);
  await host.see(1200, steady);
  assert.match(host.told().at(-1), /stopped listening/);
});

test("many watched servers that end or change at about the same time make one message", async (t) => {
  const ports = [3000, 3001, 3002, 3003, 3004, 3005];
  const servers = ports.map((port) => at(port, shop, { project: `app${port}`, project_root: `/work/app${port}` }));
  const host = await watching(t, servers);
  await host.see(20, steady);
  assert.deepEqual(host.told(), ["6 watched ports changed. Stopped: app3000 (3000), app3001 (3001), app3002 (3002) and 3 more."]);
  assert.deepEqual(host.offers.at(-1), ["Show Log", "End Watches…"]);

  const four = await watching(t, servers.slice(0, 4));
  await four.see(20, steady);
  assert.deepEqual(four.told(), ["4 watched ports changed. Stopped: app3000 (3000), app3001 (3001), app3002 (3002), app3003 (3003)."]);

  const later = await watching(t, servers.slice(0, 3));
  await later.see(LOOK, steady, servers[1], servers[2]);
  await later.see(LOOK, steady, servers[2]);
  await later.see(60, steady, servers[2], at(3001, blog, { pid: 200 }));
  assert.deepEqual(later.told(), ["2 watched ports changed. Stopped: app3000 (3000). Replaced: app3001 (3001) by blog."]);
});

test("once one port has settled after a message, a message speaks of all that have changed", async (t) => {
  const servers = [3000, 3001, 3002].map((port) => at(port, shop, { project: `app${port}` }));
  const host = await watching(t, servers);
  await host.see(20, steady);
  await host.see(LOOK, steady, servers[0]);
  await host.see(LOOK, steady, servers[0], servers[1]);
  await host.see(120, steady, ...servers);
  assert.deepEqual(host.told().slice(1), ["3 watched ports changed. Back: app3000 (3000), app3001 (3001), app3002 (3002)."]);

  // One of them has just been told about, and the other never.
  const mixed = await watching(t, servers.slice(0, 2));
  await mixed.see(20, steady, servers[1]);
  await mixed.see(65, steady, servers[0], servers[1]);
  assert.equal(mixed.told().length, 2);
  await mixed.see(300, steady);
  assert.deepEqual(mixed.told().slice(2), ["2 watched ports changed. Stopped: app3000 (3000), app3001 (3001)."]);
});

test("a message about several ports names who stopped, and claims that nobody looked only if that is true of all", async (t) => {
  const api = at(4000, shop, { project: "api" });
  const host = await watching(t, [shop(), api]);
  await host.see(20, steady, blog(), api);
  await host.see(3600, steady, blog(), api);
  await host.see(20, steady);
  assert.deepEqual(host.told().slice(1), ["2 watched ports changed. Stopped: blog (3000), api (4000)."]);

  for (const [later, claim] of [[LOOK, ""], [0, " while Port Harbour was not looking"]]) {
    const kept = {};
    const before = await watching(t, [shop(), api], { kept });
    before.deactivate();
    const after = openWindow(t, { kept });
    await after.see(later, steady, api);
    await after.see(20, steady);
    assert.deepEqual(after.told(), [`2 watched ports changed${claim}. Stopped: shop (3000), api (4000).`]);
  }
});

test("a server that goes a moment before others does not wait for them for ever", async (t) => {
  const servers = [3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007].map((port) => at(port, shop));
  const host = await watching(t, servers);
  for (let gone = 1; gone <= servers.length; gone++) await host.see(LOOK, steady, ...servers.slice(gone));
  assert.ok(host.told().length >= 1, "the first has been gone for 35 seconds");
  await host.see(60, steady);
  assert.ok(host.told().length <= 3, `${host.told().length} messages for one event`);
});

test("a message shows the listener or the log, and ends the watch", async (t) => {
  let button = "Show Log";
  const host = await watching(t, [shop()], { answer: (text, ...buttons) => buttons.find((name) => name === button) });
  const view = makeView();
  view.visible = false;
  host.sidebar.provider.resolveWebviewView(view);
  view.webview.send({ type: "ready" });
  view.visible = true;
  view.change();
  await host.see(20, steady);
  assert.deepEqual(view.messages.filter(({ type }) => type === "show").map(({ row }) => row), [undefined]);
  assert.ok(view.shown);

  button = "Show Listener";
  await host.see(65, steady, shop({ pid: 101 }));
  const { type, row } = view.messages.findLast((message) => message.type === "show");
  assert.deepEqual([type, row.port, row.pid], ["show", 3000, 101]);

  button = "End Watch";
  await host.see(600, steady, shop({ pid: 101 }));
  await host.see(600, steady);
  assert.equal(host.told().length, 3);
  assert.deepEqual(view.messages.findLast((message) => message.type === "watches").watches, []);
  await host.see(600, steady, shop());
  assert.equal(host.told().length, 3);
});

test("another server at the same port neither hides the one that is meant nor stands in for it", async (t) => {
  const daemon = listener({ local: "*:3000", pid: 7, process: "daemon" });
  const host = await watching(t, [shop()], { answer: (text, show) => show });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  view.webview.send({ type: "ready" });
  await host.see(60, steady, daemon, shop());
  assert.deepEqual(host.told(), []);
  await host.see(20, steady, daemon);
  assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:01. daemon listens there now."]);
  await host.see(90, steady, daemon, shop({ pid: 101 }));
  assert.equal(host.told()[1], "shop came back to port 3000 at 12:01.");
  assert.deepEqual(view.messages.filter(({ type }) => type === "show").map(({ row }) => row.pid), [7, 101]);
});

test("without a view a message opens the one in the Activity Bar, which shows what was asked for as soon as it can", async (t) => {
  const view = makeView();
  const host = await watching(t, [shop()], {
    answer: (text, show) => show,
    execute: (command) => { if (command === "harbour.sidebar.focus") host.sidebar.provider.resolveWebviewView(view); }
  });
  await host.see(20, steady);
  assert.deepEqual(host.executed.at(-1), ["harbour.sidebar.focus"]);
  assert.equal(view.messages.some(({ type }) => type === "show"), false, "the page does not listen yet");
  view.webview.send({ type: "ready" });
  assert.deepEqual([view.messages.at(-1).type, view.messages.at(-1).row], ["show", undefined]);
  view.webview.send({ type: "ready" });
  assert.equal(view.messages.filter(({ type }) => type === "show").length, 1);
});

test("a message about several watches lists them, with those ticked that it was about", async (t) => {
  const servers = [3001, 3002, 3000].map((port) => at(port, shop));
  const host = await watching(t, servers, { answer: (text, show, end) => end });
  await host.see(20, steady, servers[1]);
  const { items, options } = host.picks.at(-1);
  assert.equal(options.canPickMany, true);
  assert.deepEqual(items.map(({ label, description, picked }) => [label, description, picked]), [
    ["3000", "Next.js · shop · Nothing listens", true], ["3001", "Next.js · shop · Nothing listens", true],
    ["3002", "Next.js · shop · Listening", false]
  ]);
  assert.deepEqual(host.notices.at(-1), ["status", "No longer watching ports 3000, 3001, 3002"]);
});

test("the button of an old message ends no newer watch", async (t) => {
  const pressed = [];
  const host = await watching(t, [shop()], { answer: () => new Promise((resolve) => pressed.push(resolve)) });
  await host.see(20, steady);
  await host.command("harbour.endWatch");
  host.listening = [steady, blog()];
  await host.command("harbour.watchPort");
  pressed[0]("End Watch");
  await flush();
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour $(eye) 1");
  await host.see(LOOK, steady, blog());
  await host.see(20, steady);
  pressed[1]("End Watch");
  await flush();
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour");
});

test("a watch survives a reload, and what has changed since is told once", async (t) => {
  const kept = {};
  const before = await watching(t, [shop()], { kept });
  before.deactivate();
  assert.equal(before.children.at(-1).signal, "SIGTERM");

  const reloaded = openWindow(t, { kept });
  assert.equal(reloaded.children.length, 1, "nobody has to open a view");
  assert.match(reloaded.statusBarItem.tooltip, /Watching:\n3000 · shop$/, "nobody has looked yet");
  await reloaded.see(60, steady, shop({ pid: 101 }));
  assert.deepEqual(reloaded.told(), []);
  reloaded.deactivate();

  const after = openWindow(t, { kept });
  await after.see(15, steady);
  assert.deepEqual(after.told(), ["shop stopped listening on port 3000 while Port Harbour was not looking."]);
  await after.see(60, steady);
  after.deactivate();
  const again = openWindow(t, { kept });
  await again.see(600, steady);
  assert.deepEqual(again.told(), []);
  assert.equal(openWindow(t, { kept: {} }).children.length, 0, "another workspace has no watches");
});

test("what VS Code keeps is the port, the project and what was told, and nothing else of a row", async (t) => {
  const kept = {};
  const secret = "s3cr3t";
  await watching(t, [shop({ user: secret, remote: secret, service: secret, command: secret, forward: { kind: "ssh", host: secret } })], { kept });
  assert.deepEqual(Object.values(kept).map(JSON.parse), [{
    resting: false,
    watches: [{
      port: 3000, name: { project: "shop", program: "Next.js" }, owners: [{ kind: "folder", name: "/work/shop", project: "shop" }],
      told: { is: "up" }
    }]
  }]);
});

test("kept data that is no watch is left out, and the rest still counts", async (t) => {
  const owner = { kind: "folder", name: "/work/shop" };
  const good = { port: 3000, name: { project: "shop" }, owners: [owner], told: { is: "up" } };
  const bad = [
    null, 7, "3000", [], {}, { ...good, port: "3000" }, { ...good, port: 0 }, { ...good, port: 70_000 }, { ...good, port: 1.5 },
    { ...good, told: "up" }, { ...good, told: { is: "constructor" } }, { ...good, owners: undefined }, { ...good, owners: "all" },
    ...[null, { ...owner, kind: "constructor" }, { ...owner, name: 5 }, { ...owner, project: 5 }].map((other) => ({ ...good, owners: [owner, other] }))
  ];
  for (const stored of [undefined, null, 5, "x", [], {}, { watches: "all" }, { watches: bad }]) {
    const host = openWindow(t, { kept: { "harbour.watches": JSON.stringify(stored) } });
    assert.equal(host.children.length, 0);
    assert.equal(host.statusBarItem.text, "$(plug) Port Harbour");
  }
  const host = openWindow(t, { kept: { "harbour.watches": JSON.stringify({ watches: [...bad, { ...good, name: 5 }] }) } });
  assert.equal(host.children.length, 1);
  await host.see(15, steady);
  assert.deepEqual(host.told(), ["The server stopped listening on port 3000 while Port Harbour was not looking."]);

  const both = openWindow(t, { kept: { "harbour.watches": JSON.stringify({ watches: [{ ...good, port: 4000 }, good] }) } });
  assert.match(both.statusBarItem.tooltip, /Watching:\n3000 · shop\n4000 · shop$/, "in the order of their ports");
});

test("after the computer slept nobody claims to know when a server went", async (t) => {
  const host = await watching(t, [shop()]);
  await host.miss(7200);
  await host.see(20, steady);
  assert.deepEqual(host.told(), ["shop stopped listening on port 3000 while Port Harbour was not looking."]);
});

test("a change just before the computer slept is told only if it is still so after that", async (t) => {
  for (const [after, expected] of [
    [[], "shop stopped listening on port 3000 at 12:00."],
    [[blog()], "shop stopped listening on port 3000 at 12:00. blog listens there now."],
    [[listenerAt(3000, { pid: null, process: "?" })], "shop stopped listening on port 3000 at 12:00. Another program listens there now."]
  ]) {
    const host = await watching(t, [shop()]);
    await host.see(LOOK, steady, blog());
    await host.miss(7200);
    await host.see(LOOK, steady, ...after);
    assert.deepEqual(host.told(), [], "one look can miss a server");
    await host.see(30, steady, ...after);
    assert.deepEqual(host.told(), [expected]);
  }
});

test("without a view the scanner looks every five seconds, and only while something is watched", async (t) => {
  const host = openWindow(t);
  host.listening = [shop()];
  assert.equal(host.children.length, 0);
  await host.command("harbour.watchPort");
  const interval = ({ args }) => args[args.indexOf("--interval") + 1];
  assert.deepEqual(host.children.map(interval), ["5000"]);

  host.command("harbour.show");
  assert.deepEqual(host.children.map(interval), ["5000", "700"]);
  assert.equal(host.children[0].signal, "SIGTERM");
  host.panels[0].dispose();
  assert.deepEqual(host.children.map(interval), ["5000", "700", "5000"]);
  await host.command("harbour.endWatch");
  assert.equal(host.children.length, 3);
  assert.equal(host.children[2].signal, "SIGTERM");

  const slow = openWindow(t, { settings: { intervalMs: 10_000 } });
  slow.listening = [shop()];
  await slow.command("harbour.watchPort");
  assert.deepEqual(slow.children.map(interval), ["10000"]);
});

test("without a view the palette still finds what has started since the last look", async (t) => {
  const host = await watching(t, [shop()]);
  host.listening = [steady, shop(), at(5173, blog)];
  await host.command("harbour.findPort");
  assert.deepEqual(host.picks[1].items.map(({ label }) => label), ["3000", "5173", "9000"]);
});

test("closing the harbour lets the watches rest until it opens again, also after a reload", async (t) => {
  const kept = {};
  const host = await watching(t, [shop()], { kept, pick: (items, { canPickMany } = {}) => (canPickMany ? undefined : items.find(({ label }) => label === "3000")) });
  host.command("harbour.close");
  assert.equal(host.children.at(-1).signal, "SIGTERM");
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour $(eye-closed) 1");
  assert.deepEqual(host.statusBarItem.tooltip.split("\n").slice(2), ["Paused until you open Port Harbour:", "3000 · shop"]);
  await host.command("harbour.endWatch");
  assert.equal(host.picks.at(-1).items[0].description, "Next.js · shop", "nobody knows how it is now");
  host.deactivate();

  const reloaded = openWindow(t, { kept });
  assert.equal(reloaded.children.length, 0);
  assert.equal(reloaded.statusBarItem.text, "$(plug) Port Harbour $(eye-closed) 1");
  reloaded.command("harbour.show");
  assert.equal(reloaded.children.length, 1);
  assert.equal(reloaded.statusBarItem.text, "$(plug) Port Harbour $(eye) 1");
  await reloaded.see(15, steady);
  assert.equal(reloaded.told().length, 1);
  reloaded.panels[0].dispose();
  assert.equal(reloaded.children.length, 2, "it was opened, so the watch goes on without the view");
});

test("a new watch opens a closed harbour", async (t) => {
  const host = openWindow(t);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.command("harbour.close");
  host.listening = [shop()];
  await host.command("harbour.watchPort");
  assert.equal(view.messages.findLast(({ type }) => type === "controls").closed, false);
  assert.equal(host.children.length, 2);
  assert.equal(host.children[1].signal, undefined);
});

test("the status bar shows how many ports are watched and how they are", async (t) => {
  const host = await watching(t, [at(4000, blog), shop()]);
  const { statusBarItem } = host;
  assert.equal(statusBarItem.text, "$(plug) Port Harbour $(eye) 2");
  assert.equal(statusBarItem.accessibilityInformation.label, "Port Harbour. Watching, 2 ports");
  assert.deepEqual(statusBarItem.tooltip.split("\n"), [
    "Open Port Harbour", "", "Watching:", "3000 · shop · Listening", "4000 · blog · Listening"
  ]);
  const taker = at(4000, shop, { pid: 100 });
  await host.see(20, steady, taker);
  const now = ["3000 · shop · Nothing listens", "4000 · blog · Now Next.js · shop"];
  assert.deepEqual(statusBarItem.tooltip.split("\n").slice(3), now);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  view.webview.send({ type: "ready" });
  assert.equal(host.children.length, 2, "a view has a scanner that looks more often");
  assert.deepEqual(statusBarItem.tooltip.split("\n").slice(3), now, "which takes over what the other one knew");
  const shown = () => view.messages.filter(({ type }) => type === "watches").map(({ watches }) => watches.map((watch) => watch.now.is));
  assert.deepEqual(shown(), [["down", "taken"]]);
  await host.see(20, steady, taker);
  assert.equal(shown().length, 1, "a view is told only what is new");
  await host.see(LOOK, steady, taker, shop());
  assert.deepEqual(shown().slice(1), [["up", "taken"]]);
  await host.command("harbour.endWatch");
  assert.deepEqual([statusBarItem.text, statusBarItem.tooltip], ["$(plug) Port Harbour", "Open Port Harbour"]);
  assert.equal(statusBarItem.accessibilityInformation, undefined);
});

test("a scanner that ends is started again for a watch, and the status bar tells of it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const host = await watching(t, [shop()]);
  host.children[0].emit("close", 1, null);
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour $(warning) 1");
  assert.match(host.statusBarItem.tooltip, /scanner does not run.*:\n3000 · shop$/);
  t.mock.timers.tick(29_000);
  assert.equal(host.children.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(host.children.length, 2);
  assert.equal(host.statusBarItem.text, "$(plug) Port Harbour $(eye) 1");
  await host.miss(30);
  await host.see(60, steady, shop());
  assert.deepEqual(host.told(), []);

  host.children[1].emit("error", new Error("not executable"));
  host.command("harbour.close");
  t.mock.timers.tick(60_000);
  assert.equal(host.children.length, 2, "a closed harbour starts nothing");
  const unwatched = openWindow(t);
  unwatched.command("harbour.show");
  unwatched.children[0].emit("close", 1, null);
  t.mock.timers.tick(60_000);
  assert.equal(unwatched.children.length, 1, "the view offers that by itself");
});

const engine = (extra) => listenerAt(8080, { local: "*:8080", ipv6: true, pid: 900, process: "com.docker.backend", container_engine: "docker", ...extra });
const twin = engine({ ipv6: false });

const blogContainer = container({ id: "b10c".repeat(16), name: "blog-web-1", project: "blog" });

/** A window without a view that watches the container at this port, while Docker lists what `running` gives. */
const watchingContainer = (t, running, options) => watching(t, [engine()], { settings: { docker: true }, docker: dockerWith(running), ...options });
const minute = (text) => text.replace(/\d\d:\d\d/, "hh:mm");

test("a container that gives way to another is told, also if the port was never seen empty", async (t) => {
  for (const gap of [0, LOOK]) {
    let running = [container()];
    const host = await watchingContainer(t, () => running);
    await host.see(300, steady, engine(), twin);
    assert.deepEqual(host.told(), []);
    await host.see(gap, steady);
    running = [blogContainer];
    await host.see(90, steady, engine(), twin);
    assert.deepEqual(host.told().map(minute), ["shop-web-1 stopped listening on port 8080 at hh:mm. blog-web-1 listens there now."]);
  }
});

test("a container that gave way to another before a reload is told without a time", async (t) => {
  const kept = {};
  (await watchingContainer(t, [container()], { kept })).deactivate();
  const after = openWindow(t, { kept, settings: { docker: true }, docker: dockerWith([blogContainer]) });
  await after.see(60, steady, engine(), twin);
  assert.deepEqual(after.told(), ["shop-web-1 stopped listening on port 8080 while Port Harbour was not looking. blog-web-1 listens there now."]);
});

test("whether a container is back is known only once Docker says so", async (t) => {
  const unknown = engine({ pid: null, process: "?", container_engine: undefined });
  const silent = () => { throw new Error("no daemon"); };
  let running = () => [container()];
  const host = await watchingContainer(t, () => running());
  running = () => [];
  await host.see(20, steady);
  assert.deepEqual(host.told().map(minute), ["shop-web-1 stopped listening on port 8080 at hh:mm."]);
  running = silent;
  await host.see(600, steady, unknown);
  assert.equal(host.told().length, 1);
  assert.match(host.statusBarItem.tooltip, /8080 · shop-web-1$/, "nobody can tell who listens there now");
  running = () => [];
  await host.see(100, steady, unknown);
  assert.deepEqual(host.told().slice(1), ["Another program started listening on port 8080 at 12:00, in place of shop-web-1."]);
  running = () => [container()];
  await host.see(140, steady, unknown);
  assert.match(host.told()[2], /^shop-web-1 came back to port 8080 at 12:1\d\.$/);
  assert.equal(host.told().length, 3);

  // After a reload Docker may take a while, too.
  for (const [state, expected] of [
    [{ is: "taken", by: { container: "blog-web-1" } }, "shop-web-1 came back to port 8080 while Port Harbour was not looking."],
    [{ is: "up" }]
  ]) {
    const watch = { port: 8080, name: { container: "shop-web-1" }, owners: [{ kind: "compose", name: "shop" }], told: state };
    running = silent;
    const reloaded = openWindow(t, {
      kept: { "harbour.watches": JSON.stringify({ watches: [watch] }) }, settings: { docker: true }, docker: dockerWith(() => running())
    });
    await reloaded.see(120, steady, engine(), twin);
    assert.deepEqual(reloaded.told(), []);
    running = () => [container()];
    await reloaded.see(90, steady, engine(), twin);
    assert.deepEqual(reloaded.told(), [expected].filter(Boolean));
  }
});

test("a container that Docker no longer lists has stopped, unless the docker command talks to another engine by now", async (t) => {
  const unknown = engine({ pid: null, process: "?", container_engine: undefined });
  for (const [endpoint, expected] of [
    ["unix:///var/run/docker.sock", ["shop-web-1 stopped listening on port 8080 at hh:mm. Another program listens there now."]],
    ["unix:///run/user/1000/docker.sock", []]
  ]) {
    let docker = dockerWith([container()]);
    const host = await watching(t, [unknown], { settings: { docker: true }, docker: (args) => docker(args) });
    await host.see(60, steady, unknown);
    docker = dockerWith([], { endpoint });
    await host.see(300, steady, unknown);
    assert.deepEqual(host.told().map(minute), expected);
  }
});

test("where Docker's engine is stays within the extension", async (t) => {
  const kept = {};
  const docker = dockerWith([container()], { endpoint: "ssh://dev@build.example" });
  const host = await watching(t, [engine()], { settings: { docker: true }, docker, kept });
  host.command("harbour.show");
  await host.see(20, steady, engine(), twin);
  const [{ messages }] = host.panels;
  assert.ok(messages.some(({ type }) => type === "docker_snapshot"));
  assert.doesNotMatch(JSON.stringify([kept, messages, host.notices]), /build\.example/);
});

test("a container that restarts while Docker does not answer has not stopped", async (t) => {
  let running = () => [container()];
  const host = await watchingContainer(t, () => running());
  await host.see(60, steady, engine(), twin);
  running = () => { throw new Error("no daemon"); };
  await host.see(10, steady);
  await host.see(120, steady, engine(), twin);
  assert.deepEqual(host.told(), []);
  running = () => [container()];
  await host.see(120, steady, engine(), twin);
  assert.deepEqual(host.told(), []);
});

test("a container that got another name is still the one that is watched", async (t) => {
  let running = [container({ project: "" })];
  const kept = {};
  const host = await watchingContainer(t, () => running, { kept });
  await host.see(60, steady, engine(), twin);
  running = [container({ project: "", name: "shop-old-1" })];
  await host.see(120, steady, engine(), twin);
  host.deactivate();
  const reloaded = openWindow(t, { kept, settings: { docker: true }, docker: dockerWith(running) });
  await reloaded.see(60, steady, engine(), twin);
  assert.deepEqual([...host.told(), ...reloaded.told()], []);
});

test("a container's port can be watched, and Docker is asked when a container may have come and once a minute", async (t) => {
  let running = [container()];
  const host = openWindow(t, { settings: { docker: true }, docker: dockerWith(() => running), ports: [8080] });
  const asked = () => host.dockerRuns.filter(([command]) => command === "ps").length;
  host.listening = [steady, engine(), twin];
  await host.command("harbour.watchPort");
  assert.deepEqual(host.picks[0].items.map(({ label, description }) => [label, description]), [["8080", "shop-web-1 · shop"], ["9000", "steady"]]);
  await host.see(300, steady, engine(), twin);
  assert.ok(asked() <= 7, `Docker was asked ${asked()} times in five minutes`);
  assert.equal(host.dockerChildren.length, 0, "without a view nothing follows Docker's events");

  await host.see(LOOK, steady);
  await host.see(60, steady, engine(), twin);
  assert.deepEqual(host.told(), [], "a restarted container");
  running = [];
  await host.see(20, steady);
  assert.deepEqual(host.told(), ["shop-web-1 stopped listening on port 8080 at 12:06."]);
  running = [blogContainer];
  await host.see(600, steady, engine(), twin);
  assert.deepEqual(host.told().slice(1), ["blog-web-1 started listening on port 8080 at 12:06, in place of shop-web-1."]);
});

test("a container without a name may be the one that is watched, but no server of a project", async (t) => {
  const kept = {};
  const named = openWindow(t, { kept, settings: { docker: true }, docker: dockerWith([container()]), ports: [8080] });
  named.listening = [steady, engine(), twin];
  await named.command("harbour.watchPort");
  named.deactivate();
  const withoutDocker = openWindow(t, { kept });
  await withoutDocker.see(60, steady, engine(), twin);
  assert.deepEqual(withoutDocker.told(), []);

  const project = await watching(t, [at(8080, shop)]);
  await project.see(20, steady, engine(), twin);
  assert.deepEqual(project.told(), ["shop stopped listening on port 8080 at 12:00. com.docker.backend listens there now."]);
});

test("a listener's own actions begin and end its watch, for every address of the port", async (t) => {
  const host = openWindow(t);
  host.command("harbour.show");
  const [{ messages, webview }] = host.panels;
  const rows = [shop(), shop({ local: "[::1]:3000", ipv6: true }), listenerAt(3001, { pid: 100 }), listener({ proto: "UDP", clients: undefined })];
  const act = async (action, row) => {
    const { proto, ipv6, local, remote, pid, process, user } = row;
    webview.send({ type: "rowAction", action, proto, ipv6, local, remote, pid, process, user });
    await flush();
  };
  const marks = () => messages.findLast(({ type }) => type === "snapshot").data.conns.map(({ watched }) => watched);
  await host.see(LOOK, ...rows);
  await act("watch", rows[3]);
  await act("unwatch", rows[0]);
  assert.deepEqual([marks(), host.notices], [[undefined, undefined, undefined, undefined], []]);

  await act("watch", rows[1]);
  assert.deepEqual(marks(), [true, true, undefined, undefined]);
  assert.deepEqual(messages.findLast(({ type }) => type === "watches"), {
    type: "watches", watches: [{ port: 3000, name: { project: "shop", program: "Next.js" }, now: { is: "up" } }]
  });
  assert.deepEqual(host.notices.pop(), ["status", "Watching port 3000"]);
  await host.see(LOOK, ...rows);
  assert.deepEqual(marks(), [true, true, undefined, undefined]);
  await act("watch", rows[0]);
  assert.deepEqual(host.notices, [], "it is watched already");
  await act("unwatch", rows[0]);
  assert.deepEqual(marks(), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(host.notices.pop(), ["status", "No longer watching port 3000"]);

  await act("watch", rows[0]);
  webview.send({ type: "endWatch", port: "3000" });
  webview.send({ type: "endWatch" });
  assert.deepEqual(marks(), [true, true, undefined, undefined]);
  webview.send({ type: "endWatch", port: 3000 });
  assert.deepEqual(marks(), [undefined, undefined, undefined, undefined]);
});

test("the palette offers what is not watched yet, and ends what is", async (t) => {
  const host = openWindow(t);
  await host.command("harbour.watchPort");
  assert.deepEqual(host.notices.pop(), ["info", "No TCP port is listening."]);
  await host.command("harbour.endWatch");
  assert.deepEqual(host.notices.pop(), ["info", "No port is watched. Choose Watch Port… to begin."]);

  host.listening = [at(8000, blog), shop(), shop({ local: "[::1]:3000", ipv6: true }), listener({ proto: "UDP", port: 5353, clients: undefined })];
  await host.command("harbour.watchPort");
  const offered = ({ items }) => items.map(({ label, description }) => `${label} ${description}`);
  assert.deepEqual(offered(host.picks[0]), ["3000 Next.js · shop", "8000 Vite · blog"]);
  await host.command("harbour.watchPort");
  assert.deepEqual(offered(host.picks[1]), ["8000 Vite · blog"]);

  await host.see(LOOK, ...host.listening);
  await host.command("harbour.endWatch");
  assert.deepEqual(offered(host.picks[2]), ["3000 Next.js · shop · Listening"]);
  assert.deepEqual(host.notices.pop(), ["status", "No longer watching port 3000"]);
  assert.equal(host.children[0].signal, "SIGTERM");

  host.listening = [shop()];
  await host.command("harbour.watchPort");
  await host.command("harbour.watchPort");
  assert.deepEqual(host.notices.pop(), ["info", "Every listening port is watched already."]);
});

test("the list of ports offers to begin and to end a watch", async (t) => {
  let wanted = "Watch port";
  const host = openWindow(t, { pick: (items) => items.find(({ label }) => label === wanted) ?? items[0] });
  host.listening = [shop()];
  await host.command("harbour.findPort");
  assert.deepEqual(host.picks[1].items.find(({ label }) => label === "Watch port").description, "shop");
  assert.deepEqual(host.notices.pop(), ["status", "Watching port 3000"]);
  wanted = "End watch";
  await host.command("harbour.findPort");
  assert.equal(host.picks[3].items.some(({ label }) => label === "Watch port"), false);
  assert.deepEqual(host.notices.pop(), ["status", "No longer watching port 3000"]);
});

test("a scan that fails, a list that is dismissed and a server without a known owner do no harm", async (t) => {
  const failing = openWindow(t, { scan: () => { throw new Error("no scanner"); } });
  await failing.command("harbour.watchPort");
  assert.deepEqual(failing.notices, [["error", "Scan failed: no scanner"]]);
  const dismissed = openWindow(t, { pick: () => undefined });
  dismissed.listening = [shop()];
  await dismissed.command("harbour.watchPort");
  assert.equal(dismissed.children.length, 0);

  const unknown = listener({ pid: null, process: "?", user: "?" });
  const host = await watching(t, [unknown]);
  await host.see(60, steady, unknown);
  await host.see(20, steady);
  assert.deepEqual(host.told(), ["The server stopped listening on port 3000 at 12:01."]);
});

test("the commands that a message or the page names are in the palette", () => {
  const { contributes } = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const titles = Object.fromEntries(contributes.commands.map(({ command, title, category }) => [command, `${category}: ${title}`]));
  assert.deepEqual(["watchPort", "endWatch", "showLog", "exportLog"].map((name) => titles[`harbour.${name}`]), [
    "Port Harbour: Watch Port…", "Port Harbour: End Watch…", "Port Harbour: Show Log", "Port Harbour: Export Log…"
  ]);
});
