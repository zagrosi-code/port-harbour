import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { flush, frame, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";

const shop = listener({ project: "storefront", project_root: "/srv/shop", framework: "Next.js", clients: 2 });
const idle = listener({ port: 8000, local: "*:8000", pid: 456, process: "python3" });
const forward = listenerAt(9000, { pid: 789, process: "ssh", forward: { kind: "ssh", target_port: 8080 } });

/** Picks by the start of a label, in turn. Anything else closes the list. */
const choose = (...labels) => (items) => {
  const label = labels.shift();
  return label && items.find((item) => item.label.startsWith(label));
};
const shown = ({ items }) => items.map(({ label, description }) => [label, description]);
const TOO_LATE = "PID 123 changed since confirmation opened. Refresh and try again.";

/** A harbour with a mounted sidebar and a running scanner. */
function live(rows, options) {
  const host = openHost(options);
  host.sidebar.provider.resolveWebviewView(makeView());
  host.publish(...rows);
  return host;
}

test("both commands are in the Command Palette under the words people were promised", () => {
  const { commands } = JSON.parse(readFileSync("package.json", "utf8")).contributes;
  const titles = Object.fromEntries(commands.map(({ command, category, title }) => [command, `${category}: ${title}`]));
  assert.equal(titles["harbour.findPort"], "Port Harbour: Find Port…");
  assert.equal(titles["harbour.stopProcess"], "Port Harbour: Stop Process or Container on Port…");
  assert.ok(["harbour.findPort", "harbour.stopProcess"].every((name) => openHost().commandNames().includes(name)));
});

test("Find Port lists listeners by port with project, framework, process and activity", async () => {
  const host = live([
    forward, idle, shop,
    listener({ port: 5353, proto: "UDP", clients: undefined }),
    listener({ port: 50000, state: "ESTABLISHED", remote: "127.0.0.1:3000", clients: undefined }),
    listener({ port: 22, local: "*:22", pid: null, process: "?", clients: undefined })
  ]);
  await host.command("harbour.findPort");
  assert.deepEqual(shown(host.picks[0]), [
    ["22", "Network · Process unknown · Clients unknown"],
    ["3000", "Localhost · storefront · Next.js · node (123) · Connected · 2"],
    ["8000", "Network · python3 (456) · Idle"],
    ["9000", "Localhost · SSH forward → 8080 · ssh (789) · Idle"]
  ]);
  assert.equal(host.picks[0].options.matchOnDescription, true);
  assert.equal(host.picks.length, 1);
  assert.deepEqual([host.scans, host.executed, host.prompts], [[], [], []], "a running harbour already knows its ports");
});

test("one server on IPv4 and IPv6 is one entry with the busier activity", async () => {
  const both = [listener({ local: "*:3000" }), listener({ local: "*:3000", ipv6: true, clients: 4 })];
  for (const rows of [both, both.toReversed()]) {
    const host = live(rows);
    await host.command("harbour.findPort");
    assert.deepEqual(shown(host.picks[0]), [["3000", "Network · node (123) · Connected · 4"]]);
  }
  const unknown = live([listener({ local: "*:3000" }), listener({ local: "*:3000", ipv6: true, clients: undefined })]);
  await unknown.command("harbour.findPort");
  assert.deepEqual(shown(unknown.picks[0]), [["3000", "Network · node (123) · Clients unknown"]], "a partial count must not look idle");

  for (const row of both) {
    const marked = openHost();
    const view = makeView();
    marked.sidebar.provider.resolveWebviewView(view);
    marked.publish(...both);
    view.webview.send({ ...row, type: "markForward", marked: true });
    await marked.command("harbour.findPort");
    assert.deepEqual(shown(marked.picks[0]), [["3000", "Network · Marked forward · node (123) · Connected · 4"]], "the mark explains why there is no stop");
  }
});

test("listeners that share a port stay apart when their process or address differs", async () => {
  const host = live([
    listener(), listener({ local: "[::1]:3000", ipv6: true }), listener({ pid: 124 }), listener({ local: "192.0.2.4:3000" }),
    listener({ local: "127.0.0.10:3000" }),
    listener({ port: 4000, local: "*:4000", project: undefined, project_root: "/srv/tools" })
  ]);
  await host.command("harbour.findPort");
  assert.deepEqual(shown(host.picks[0]), [
    ["3000", "Localhost · node (123) · Idle"],
    ["3000", "Localhost · node (124) · Idle"],
    ["3000", "Network · 192.0.2.4:3000 · node (123) · Idle"],
    ["3000", "Localhost · 127.0.0.10:3000 · node (123) · Idle"],
    ["4000", "Network · tools · node (123) · Idle"]
  ]);
});

test("a picked port offers the inspector's actions, and runs the chosen one", async () => {
  const host = live([shop], { pick: choose("3000", "Open terminal") });
  await host.command("harbour.findPort");
  assert.deepEqual(shown(host.picks[1]), [
    ["Open in browser", "http://127.0.0.1:3000"],
    ["Copy address", "127.0.0.1:3000"],
    ["Open project folder", "/srv/shop"],
    ["Open terminal", "/srv/shop"],
    ["Watch port", "storefront"],
    ["Stop process", "node (123)"]
  ]);
  assert.deepEqual(host.terminals.map(({ options }) => options), [{ name: "shop", cwd: "/srv/shop" }]);

  const protectedPort = live([forward], { pick: choose("9000") });
  await protectedPort.command("harbour.findPort");
  assert.deepEqual(shown(protectedPort.picks[1]).map(([label]) => label), ["Open in browser", "Copy address", "Watch port"]);

  const windows = live([{ ...shop, project_root: "\\\\?\\C:\\work\\shop" }], { pick: choose("3000") });
  await windows.command("harbour.findPort");
  assert.deepEqual(shown(windows.picks[1]).slice(2, 4), [["Open project folder", "C:\\work\\shop"], ["Open terminal", "C:\\work\\shop"]]);
});

test("closed, Find Port scans once and leaves nothing running", async () => {
  const host = openHost({ scan: () => frame(idle), pick: choose("8000", "Open in browser") });
  await host.command("harbour.findPort");
  assert.deepEqual(host.scans.map(({ binary, args }) => [binary, args]), [["portharbour", ["--once"]]]);
  assert.ok(host.scans[0].options.signal instanceof AbortSignal, "a scanner that hangs must be given up");
  assert.equal(host.children.length, 0);
  assert.deepEqual(host.executed.map(([command, uri]) => [command, String(uri)]), [["vscode.open", "http://localhost:8000"]]);

  host.command("harbour.show");
  host.command("harbour.close");
  await host.command("harbour.findPort");
  assert.equal(host.scans.length, 2);
  assert.equal(host.children.length, 1);
  assert.equal(host.children[0].signal, "SIGTERM");
});

test("a scan never reaches the views, and a stream that has not answered yet does not block a command", async () => {
  const host = openHost({ scan: () => frame(idle) });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  await host.command("harbour.findPort");
  assert.equal(host.scans.length, 1);
  assert.deepEqual(shown(host.picks[0]), [["8000", "Network · python3 (456) · Idle"]]);
  assert.deepEqual(view.messages, []);
});

test("a stream that answers during a scan is newer than the scan", async () => {
  const late = Promise.withResolvers();
  const host = openHost({ scan: () => late.promise, pick: choose("3000", "Copy address") });
  host.sidebar.provider.resolveWebviewView(makeView());
  const search = host.command("harbour.findPort");
  host.publish({ ...shop, pid: 124, clients: 0 });
  await flush();
  late.resolve(frame(shop));
  await search;
  assert.deepEqual(shown(host.picks[0]), [["3000", "Localhost · storefront · Next.js · node (124) · Idle"]]);
  assert.deepEqual(host.copied, ["127.0.0.1:3000"]);
});

test("Stop Process leaves out what cannot be stopped and asks as the inspector does", async () => {
  const rows = [
    shop, forward,
    listenerAt(9001, { pid: 789, process: "ssh" }),
    listener({ port: 22, local: "*:22", pid: null, process: "?" }),
    listener({ port: 5353, local: "*:5353", proto: "UDP", clients: undefined })
  ];
  const host = live(rows, { pick: choose("3000"), confirm: () => "Kill" });
  await host.command("harbour.stopProcess");
  assert.deepEqual(shown(host.picks[0]).map(([label]) => label), ["3000"]);
  assert.match(host.picks[0].options.placeHolder, /forward/);
  assert.equal(host.picks.length, 1);
  assert.deepEqual(host.prompts, [["Send SIGTERM to Next.js · storefront (PID 123)?", { modal: true }, "Kill"]]);
  assert.deepEqual(host.kills, [[123, "SIGTERM"]]);
  assert.deepEqual(host.notices, [["info", "SIGTERM sent to PID 123"]]);
  assert.equal(host.scans.length, 1, "only the yes needs a scan of its own");
});

test("closed, a stop scans again after the yes and signals only the owner it asked about", async () => {
  for (const [second, kills, notice] of [
    [frame(shop), [[123, "SIGTERM"]], ["info", "SIGTERM sent to PID 123"]],
    [frame({ ...shop, process: "bash" }), [], ["info", TOO_LATE]],
    [frame({ ...shop, user: "root" }), [], ["info", TOO_LATE]],
    [frame(shop, { ...forward, pid: 123 }), [], ["info", TOO_LATE]],
    [frame({ ...shop, pid: 124 }, listenerAt(5000)), [], ["info", TOO_LATE]],
    [frame(), [], ["info", TOO_LATE]],
    ["not json", [], undefined],
    [frame({ ...shop, port: "3000" }), [], undefined],
    [new Error("scanner crashed"), [], ["error", "Kill failed: scanner crashed"]]
  ]) {
    const host = openHost({
      pick: choose("3000"), confirm: () => "Kill",
      scan: (count) => {
        if (count === 1) return frame(shop);
        if (second instanceof Error) throw second;
        return second;
      }
    });
    await host.command("harbour.stopProcess");
    assert.deepEqual(host.kills, kills);
    assert.equal(host.notices.length, 1);
    if (notice) assert.deepEqual(host.notices[0], notice);
    else assert.match(host.notices[0].join(" "), /^error Kill failed: ./);
    assert.equal(host.scans.length, 2);
    assert.equal(host.children.length, 0);
  }
});

test("closed, a declined stop neither scans again nor signals", async () => {
  for (const answer of ["Cancel", undefined]) {
    const host = openHost({ scan: () => frame(shop), pick: choose("3000"), confirm: () => answer });
    await host.command("harbour.stopProcess");
    assert.deepEqual([host.scans.length, host.prompts.length, host.kills, host.notices], [1, 1, [], []]);
  }
});

test("a mark protects its process until the listener goes, whether the harbour is open or closed", async () => {
  const host = openHost({ scan: () => frame(shop, idle) });
  const offered = async (nth) => {
    await host.command("harbour.stopProcess");
    return shown(host.picks[nth]).map(([label]) => label);
  };
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(shop, idle);
  view.webview.send({ ...shop, type: "markForward", marked: true });
  host.command("harbour.close");
  assert.deepEqual(await offered(0), ["8000"]);
  assert.deepEqual(await offered(1), ["8000"], "the mark must survive more than one scan");
  host.command("harbour.show");
  host.publish(shop, idle);
  assert.deepEqual(await offered(2), ["8000"]);
  host.publish(idle);
  host.publish(shop, idle);
  assert.deepEqual(await offered(3), ["3000", "8000"]);
});

test("a mark stays with its process when the next scanner reads another name for it", async () => {
  const host = openHost({ scan: () => frame({ ...shop, process: "next-server", user: "shop" }, idle) });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(shop, idle);
  view.webview.send({ ...shop, type: "markForward", marked: true });
  host.command("harbour.close");
  await host.command("harbour.stopProcess");
  assert.deepEqual(shown(host.picks[0]).map(([label]) => label), ["8000"]);
});

test("a list that went stale acts on nothing", async () => {
  for (const command of ["harbour.findPort", "harbour.stopProcess"]) {
    for (const [rows, action] of [[[{ ...shop, pid: 124 }], "Copy address"], [[], "Copy address"], [[shop, { ...forward, pid: 123 }], "Stop process"]]) {
      const pick = choose("3000", action);
      const host = live([shop], { confirm: () => "Kill", pick: (items) => { host.publish(...rows); return pick(items); } });
      await host.command(command);
      assert.deepEqual([host.kills, host.copied, host.prompts], [[], [], []]);
      assert.deepEqual(host.notices, [["info", "Port 3000 changed while the list was open. Try again."]]);
    }
  }
});

test("while one stop asks, another is not started", async () => {
  const answer = Promise.withResolvers();
  const host = live([shop, idle], { pick: (items) => items[0], confirm: () => answer.promise });
  const stops = [host.command("harbour.stopProcess")];
  await flush();
  stops.push(host.command("harbour.stopProcess"));
  await flush();
  const asked = host.prompts.length;
  answer.resolve("Kill");
  await Promise.all(stops);
  assert.equal(asked, 1);
  assert.deepEqual(host.kills, [[123, "SIGTERM"]]);
});

test("an empty list and a failed scan are explained", async () => {
  for (const [options, command, notice] of [
    [{}, "harbour.findPort", ["info", "No TCP port is listening."]],
    [{ scan: () => frame(forward) }, "harbour.stopProcess", ["info", "No listening process can be stopped from here."]],
    [{ scan: () => { throw new Error("scanner crashed"); } }, "harbour.findPort", ["error", "Scan failed: scanner crashed"]],
    [{ scan: () => { throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" }); } }, "harbour.stopProcess",
      ["error", "Scan failed: the scanner did not answer within 10 seconds"]]
  ]) {
    const host = openHost(options);
    await host.command(command);
    assert.deepEqual(host.notices, [notice]);
    assert.deepEqual(host.picks, []);
  }
  for (const scan of [() => "not json", () => frame({ ...shop, port: "3000" }), () => ({})]) {
    const host = openHost({ scan });
    await host.command("harbour.findPort");
    assert.match(host.notices[0].join(" "), /^error Scan failed: ./);
    assert.deepEqual(host.picks, []);
  }
  const missing = openHost({ settings: { binaryPath: "" }, exists: () => false });
  await missing.command("harbour.findPort");
  assert.match(missing.notices[0].join(" "), /^error Scan failed: Port Harbour binary not found\./);
  assert.equal(missing.scans.length, 0);
});
