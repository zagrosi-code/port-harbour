// Watches across reloads, sleep, closed views and a scanner that ends.
import assert from "node:assert/strict";
import test from "node:test";
import { listenerAt, makeView } from "./extension-host.mjs";
import { LOOK, at, blog, openWindow, shop, steady, watching } from "./watches.mjs";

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
