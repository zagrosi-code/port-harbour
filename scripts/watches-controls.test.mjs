// How a watch begins and ends, and what its message offers.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { flush, listener, listenerAt, makeView } from "./extension-host.mjs";
import { LOOK, at, blog, openWindow, shop, steady, watching } from "./watches.mjs";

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
