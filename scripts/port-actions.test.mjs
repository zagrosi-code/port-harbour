import assert from "node:assert/strict";
import test from "node:test";
import { flush, frame, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";

const inProject = listener({ project: "shop", project_root: "/srv/shop" });
const ACTIONS = ["open", "copy", "folder", "terminal", "stop"];

/** A sidebar showing `rows`. `act` sends what its buttons send. */
function open(rows, options) {
  const host = openHost(options);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(...rows);
  const send = async (message) => { view.webview.send(message); await flush(); };
  return Object.assign(host, { send, act: (action, row) => send({ ...row, type: "rowAction", action }) });
}

const executed = (host) => host.executed.map(([command, uri, ...rest]) => [command, String(uri), ...rest]);
const effects = ({ executed, copied, terminals, prompts, kills, notices }) =>
  ({ executed, copied, terminals, prompts, kills, notices });
const NOTHING = { executed: [], copied: [], terminals: [], prompts: [], kills: [], notices: [] };

test("a listener opens in the browser, gives its address and leads to its project", async () => {
  const host = open([inProject]);
  await host.act("open", inProject);
  await host.act("folder", inProject);
  assert.deepEqual(executed(host), [
    ["vscode.open", "http://127.0.0.1:3000"],
    ["vscode.openFolder", "file:///srv/shop", { forceNewWindow: true }]
  ]);
  await host.act("copy", inProject);
  assert.deepEqual(host.copied, ["127.0.0.1:3000"]);
  assert.deepEqual(host.notices, [["status", "Copied 127.0.0.1:3000"]]);
  await host.act("terminal", inProject);
  assert.deepEqual(host.terminals.map(({ options, shown }) => [options, shown]), [[{ name: "shop", cwd: "/srv/shop" }, true]]);
});

test("a remote window opens the address VS Code forwarded, exactly as it came back", async () => {
  const asked = [];
  const forwarded = { toString: () => "http://localhost:49160" };
  const row = listener({ local: "*:3000" });
  const host = open([row], { remoteName: "ssh-remote", external: (uri) => { asked.push(String(uri)); return forwarded; } });
  await host.act("open", row);
  assert.deepEqual(asked, ["http://localhost:3000"]);
  assert.equal(host.executed.length, 1);
  assert.equal(host.executed[0][0], "vscode.open");
  assert.equal(host.executed[0][1], forwarded);
});

test("opened and copied addresses can be reached on the machine that listens", async () => {
  for (const [row, scheme, address] of [
    [listener({ local: "*:3000" }), "http", "localhost:3000"],
    [listener({ local: "*:3000", ipv6: true }), "http", "localhost:3000"],
    [listener({ local: "[::1]:3000", ipv6: true }), "http", "localhost:3000"],
    [listener({ local: "[::ffff:0.0.0.0]:3000", ipv6: true }), "http", "localhost:3000"],
    [listener({ local: "[::ffff:127.0.0.1]:3000", ipv6: true }), "http", "127.0.0.1:3000"],
    [listener({ local: "192.0.2.4:3000" }), "http", "192.0.2.4:3000"],
    [listener({ local: "[2001:db8::4]:3000", ipv6: true }), "http", "[2001:db8::4]:3000"],
    [listenerAt(8443), "https", "127.0.0.1:8443"],
    [listenerAt(9443, { forward: { kind: "kubectl", target_port: 443 } }), "https", "127.0.0.1:9443"],
    [listenerAt(8443, { forward: { kind: "ssh", target_port: 80 } }), "http", "127.0.0.1:8443"]
  ]) {
    const host = open([row]);
    await host.act("open", row);
    await host.act("copy", row);
    assert.deepEqual(executed(host), [["vscode.open", `${scheme}://${address}`]]);
    assert.deepEqual(host.copied, [address]);
  }
});

test("a message points at a row, and nothing else in it is believed", async () => {
  const other = listener({ port: 5000, local: "127.0.0.1:5000", pid: 9, project_root: "/srv/other" });
  const host = open([inProject, other], { confirm: () => "Kill" });
  for (const change of [{ pid: 9 }, { pid: 1 }, { pid: null }, { pid: "123" }, { local: "127.0.0.1:5000" },
    { remote: "192.0.2.9:80" }, { process: "bash" }, { user: "root" }, { ipv6: true }, { proto: "UDP" }]) {
    for (const action of ACTIONS) await host.act(action, { ...inProject, ...change });
  }
  for (const action of ["toString", "", null, undefined, ["open"], "kill"]) await host.act(action, inProject);
  for (const action of ACTIONS) await host.act(action, { pid: inProject.pid });
  for (const message of [{ type: "killPid", pid: inProject.pid }, { type: "rowAction" }, null, "stop", 7]) await host.send(message);
  assert.deepEqual(effects(host), NOTHING);

  await host.act("open", { ...inProject, port: 22, service: "HTTPS", url: "https://example.invalid" });
  await host.act("folder", { ...inProject, project_root: "/etc", project: "etc" });
  await host.act("terminal", { ...inProject, project_root: "/etc", project: "etc" });
  assert.deepEqual(executed(host).map(([, uri]) => uri), ["http://127.0.0.1:3000", "file:///srv/shop"]);
  assert.equal(host.terminals[0].options.cwd, "/srv/shop");
});

test("a row that changed owner or left the last scan offers nothing", async () => {
  const host = open([inProject], { confirm: () => "Kill" });
  host.publish({ ...inProject, pid: 124 });
  for (const action of ACTIONS) await host.act(action, inProject);
  host.publish();
  for (const action of ACTIONS) await host.act(action, { ...inProject, pid: 124 });
  host.publish(inProject);
  host.children[0].emit("close", 1);
  for (const action of ACTIONS) await host.act(action, inProject);
  assert.deepEqual(effects(host), NOTHING);
});

test("the host refuses what a row cannot do, even when asked by name", async () => {
  const root = { project_root: "/srv/shop" };
  const socks = listener({ port: 1080, local: "127.0.0.1:1080", forward: { kind: "socks" } });
  for (const [actions, row, ...others] of [
    [["open"], listenerAt(5432)],
    [["open"], listenerAt(50000)],
    [["open"], listenerAt(15432, { forward: { kind: "ssh", target_port: 5432 } })],
    [["open"], listener({ framework: "Redis" })],
    [["open"], listenerAt(5672, { framework: "RabbitMQ" })],
    [["open"], listenerAt(9300, { framework: "Elasticsearch" })],
    [["open"], listenerAt(9301, { framework: "Elasticsearch" })],
    [["open"], listener({ local: "[fe80::1]:3000", ipv6: true })],
    [["open", "stop"], socks],
    [["folder", "terminal"], listener()],
    [["open", "copy", "folder", "terminal"], listener({ ...root, proto: "UDP", clients: undefined })],
    [["open", "copy", "folder", "terminal"], listener({ ...root, state: "ESTABLISHED", remote: "127.0.0.1:9", clients: undefined })],
    [["stop"], listener({ pid: null })],
    [["stop"], listener({ pid: 0 })],
    [["stop"], listener(), socks]
  ]) {
    const host = open([row, ...others], { confirm: () => "Kill" });
    for (const action of actions) await host.act(action, row);
    assert.deepEqual(effects(host), NOTHING, JSON.stringify([actions, row]));
  }
});

test("a detected web server opens on any port, and so do a broker's own page and a forwarded one", async () => {
  for (const row of [
    listenerAt(5432, { framework: "Vite" }),
    listenerAt(15672, { framework: "RabbitMQ" }),
    listenerAt(9200, { framework: "Elasticsearch" }),
    listenerAt(5432, { forward: { kind: "ssh", target_port: 80 } })
  ]) {
    const host = open([row]);
    await host.act("open", row);
    assert.equal(host.executed.length, 1, JSON.stringify(row));
  }
});

test("a folder is opened as Windows writes it", async () => {
  for (const [project_root, folder] of [["\\\\?\\C:\\work\\shop", "C:\\work\\shop"], ["\\\\?\\UNC\\nas\\work\\shop", "\\\\nas\\work\\shop"]]) {
    const row = listener({ project_root });
    const host = open([row]);
    await host.act("terminal", row);
    assert.deepEqual(host.terminals[0].options, { name: "shop", cwd: folder });
  }
});

test("a failed action says which one failed and why", async () => {
  const refuse = () => { throw new Error("no tunnel"); };
  for (const [action, options, text] of [
    ["open", { external: refuse }, "Open in browser failed: no tunnel"],
    ["folder", { execute: refuse }, "Open project folder failed: no tunnel"],
    ["folder", { exists: () => false }, "Open project folder failed: /srv/shop no longer exists"],
    ["terminal", { exists: () => false }, "Open terminal failed: /srv/shop no longer exists"]
  ]) {
    const host = open([inProject], options);
    await host.act(action, inProject);
    assert.deepEqual(host.notices, [["error", text]]);
    assert.deepEqual(host.terminals, []);
  }
});

test("a stop asks once and signals only after a yes", async () => {
  const answer = Promise.withResolvers();
  const host = open([inProject], { confirm: () => answer.promise });
  await host.act("stop", inProject);
  await host.act("stop", inProject);
  assert.deepEqual(host.prompts, [["Send SIGTERM to node · shop (PID 123)?", { modal: true }, "Kill"]]);
  assert.deepEqual(host.kills, []);
  answer.resolve("Kill");
  await flush();
  assert.deepEqual(host.kills, [[123, "SIGTERM"]]);
  assert.deepEqual(host.notices, [["info", "SIGTERM sent to PID 123"]]);
});

test("the question before a stop names what ends, beside the number of its process", async () => {
  for (const [extra, name] of [
    [{ framework: "Next.js", project: "shop" }, "Next.js · shop"],
    [{ process: "python3" }, "python3"],
    [{ process: "?" }, "Unknown program"],
    [{ project: "[shop](command:harbour.close)\n$(alert)" }, "node · [shop] (command:harbour.close) $ (alert)"]
  ]) {
    const row = listener(extra);
    const host = open([row]);
    await host.act("stop", row);
    assert.deepEqual(host.prompts.map(([question]) => question), [`Send SIGTERM to ${name} (PID 123)?`]);
  }
});

test("a yes no longer counts once the port has another owner or its process a forward, however briefly", async () => {
  const forward = listenerAt(9000, { forward: { kind: "ssh" } });
  for (const [change, meanwhile] of Object.entries({
    user: (host) => host.publish({ ...inProject, user: "root" }),
    process: (host) => host.publish({ ...inProject, process: "bash" }),
    "detected forward": (host) => host.publish(inProject, forward),
    "marked forward": (host) => host.send({ ...inProject, type: "markForward", marked: true }),
    "the port passed on": (host) => host.publish({ ...inProject, pid: 124 }, listenerAt(5000)),
    gone: (host) => host.publish()
  })) {
    const answer = Promise.withResolvers();
    const host = open([inProject], { confirm: () => answer.promise });
    await host.act("stop", inProject);
    await meanwhile(host);
    await host.send({ ...inProject, type: "markForward", marked: false });
    host.publish(inProject);
    answer.resolve("Kill");
    await flush();
    assert.deepEqual(host.kills, [], change);
    assert.deepEqual(host.notices, [["info", "PID 123 changed since confirmation opened. Refresh and try again."]], change);
  }
});

test("a yes is checked by a scan of its own, because the newest frame can be an interval old", async () => {
  const udp = listenerAt(5353, { proto: "UDP", clients: undefined });
  const connection = listener({ state: "ESTABLISHED", remote: "192.0.2.9:443", clients: undefined });
  const elsewhere = listenerAt(5000);
  for (const [change, row, found, stopped] of [
    ["nothing changed", inProject, [inProject], true],
    // A running scanner keeps the first name and user it saw for a process, and a new one reads the present ones.
    ["the process renamed itself", inProject, [{ ...inProject, process: "next-server", user: "shop" }], true],
    ["the port passed on", inProject, [{ ...inProject, pid: 124 }, elsewhere], false],
    ["a forward started", inProject, [inProject, listenerAt(9000, { forward: { kind: "ssh" } })], false],
    ["the process ended", inProject, [], false],
    ["nothing changed for UDP", udp, [udp], true],
    ["the UDP port passed on", udp, [{ ...udp, pid: 124 }, elsewhere], false],
    ["the connection stayed", connection, [connection], true],
    ["the connection ended with its process", connection, [], false]
  ]) {
    const host = open([row], { confirm: () => "Kill", scan: () => frame(...found) });
    await host.act("stop", row);
    assert.deepEqual(host.kills, stopped ? [[123, "SIGTERM"]] : [], change);
    assert.equal(host.notices.length, 1, change);
    assert.deepEqual(host.scans.map(({ args }) => args), [["--once", "--all"]], change);
  }
});

test("a frame that arrives during that scan can still take the yes back", async () => {
  const scan = Promise.withResolvers();
  const host = open([inProject], { confirm: () => "Kill", scan: () => scan.promise });
  await host.act("stop", inProject);
  host.publish({ ...inProject, pid: 124 });
  host.publish(inProject);
  scan.resolve(frame(inProject));
  await flush();
  assert.deepEqual(host.kills, []);
  assert.deepEqual(host.notices, [["info", "PID 123 changed since confirmation opened. Refresh and try again."]]);
});

test("a stop asked from a UDP port ends when the port passes on, though the process lives", async () => {
  const udp = listenerAt(5353, { proto: "UDP", clients: undefined });
  const answer = Promise.withResolvers();
  const host = open([udp, inProject], { confirm: () => answer.promise });
  await host.act("stop", udp);
  host.publish({ ...udp, pid: 124 }, inProject);
  host.publish(udp, inProject);
  answer.resolve("Kill");
  await flush();
  assert.deepEqual(host.kills, []);
});

test("a stop asked from a connection outlives that connection, not its process", async () => {
  const connection = listener({ state: "ESTABLISHED", remote: "192.0.2.9:443", clients: undefined });
  for (const [left, kills] of [[[listenerAt(5000)], [[123, "SIGTERM"]]], [[listenerAt(5000, { pid: 124 })], []]]) {
    const answer = Promise.withResolvers();
    const host = open([connection, ...left], { confirm: () => answer.promise });
    await host.act("stop", connection);
    host.publish(...left);
    answer.resolve("Kill");
    await flush();
    assert.deepEqual(host.kills, kills);
  }
});
