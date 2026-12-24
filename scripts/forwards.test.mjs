import assert from "node:assert/strict";
import test from "node:test";
import { flush, listenerAt, makeView, openHost } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

const { createElement, text, labels, SelectedSocket, SocketsTab, filterSockets } = loadWebview(`
  export { filterSockets } from "./inspector/sockets";
  export { SelectedSocket } from "./inspector/SelectedSocket";
  export { SocketsTab } from "./inspector/SocketsTab";
`);

/** A forward as the scanner sends it, for a tool that extensions up to 0.3.0 do not know. */
const relay = (kind, target_port) =>
  listenerAt(9000, { pid: 789, process: "tool", relay: { kind, ...(target_port && { target_port }) } });

/** A harbour with a sidebar that gets `rows`. `shown` is what reaches the sidebar. */
function open(rows, options) {
  const host = openHost(options);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(...rows);
  return Object.assign(host, {
    async send(message) { view.webview.send(message); await flush(); },
    shown: () => view.messages.filter(({ type }) => type === "snapshot").at(-1)?.data.conns
  });
}

const details = (conns) => SelectedSocket({ conn: conns[0], conns, onClear() {} });
const list = (conns) => text(createElement(SocketsTab, {
  snapshot: { conns }, containers: [], selected: null, filterText: "", setFilterText() {}, onSelect() {}
}));
const listed = ({ items }) => items.map(({ label, description }) => [label, description]);

test("a forward goes by its tool in the list, the details and the palette", async () => {
  const host = open([relay("socat", 5432)]);
  const rows = host.shown();
  assert.match(list(rows), /9000TCPtoolLocalhostsocat forward → 5432Idle/);
  assert.match(text(details(rows)), /routesocat forward → 5432/);
  for (const [scope, query] of [["Forwards", ""], ["All", "socat"], ["All", "forward → 5432"]]) {
    assert.deepEqual(filterSockets(rows, new Map(), scope, query), rows, `${scope} ${query}`);
  }
  await host.command("harbour.findPort");
  assert.deepEqual(listed(host.picks[0]), [["9000", "Localhost · socat forward → 5432 · tool (789) · Idle"]]);
  assert.match(list(open([relay("Cloud SQL")]).shown()), /toolLocalhostCloud SQL forwardIdle/);
});

test("the process of such a forward can neither be stopped nor marked", async () => {
  const other = listenerAt(9001, { pid: 789, process: "tool" });
  const host = open([relay("AWS SSM", 443), other]);
  const rows = host.shown();
  for (const row of rows) {
    assert.ok(!labels(details([row, ...rows])).includes("Stop process"));
    await host.send({ ...row, type: "rowAction", action: "stop" });
  }
  assert.match(text(details(rows)), /Stop forwarding in the original tool/);
  await host.command("harbour.stopProcess");
  assert.deepEqual([host.prompts, host.kills], [[], []]);

  assert.ok(!labels(details(rows)).includes("Mark as forward"));
  await host.send({ ...rows[0], type: "markForward", marked: true });
  assert.equal(host.shown()[0].marked, undefined);
});

test("a page opens where the target of a forward may serve one", () => {
  for (const [row, opens] of [
    [relay("socat", 80), true], [relay("socat", 5432), false], [relay("cloudflared"), true], [relay("Cloud Run"), true],
    [relay("Cloud SQL"), false], [relay("AlloyDB"), false], [relay("VS Code"), true]
  ]) assert.equal(labels(details(open([row]).shown())).includes("Open in browser"), opens, JSON.stringify(row.relay));
});

test("a mark that came first goes without taking the tool's own forward along", async () => {
  const { relay: _, ...plain } = relay("socat", 80);
  const host = open([plain]);
  await host.send({ ...plain, type: "markForward", marked: true });
  assert.match(list(host.shown()), /Marked forward/);
  host.publish(relay("socat", 80));
  assert.equal(host.shown()[0].marked, true);
  await host.send({ ...plain, type: "markForward", marked: false });
  assert.equal(host.shown()[0].marked, undefined);
  assert.match(list(host.shown()), /socat forward → 80/);
});

test("a tool of a later scanner is shown, and a frame that makes no sense is not", () => {
  const known = listenerAt(9002);
  assert.match(list(open([relay("next year's tool", 80)]).shown()), /next year&#x27;s tool forward → 80/);
  for (const broken of [
    relay(5), relay("socat", 70000), { ...relay("socat"), relay: null }, { ...relay("socat"), relay: { kind: "" } },
    { ...relay("socat"), proto: "UDP", clients: undefined }, { ...relay("socat"), state: "ESTABLISHED", clients: undefined }
  ]) {
    const host = open([known]);
    host.publish(broken);
    assert.deepEqual(host.shown().map(({ port }) => port), [9002], JSON.stringify(broken));
  }
});

test("the process of a tunnel cannot be stopped, on any of its rows", async () => {
  // Its listener is only a page about itself, but the tunnel ends with the process.
  const page = listenerAt(20241, { pid: 700, process: "cloudflared", tunnel: "cloudflared" });
  const datagrams = listenerAt(50000, { pid: 700, process: "cloudflared", tunnel: "cloudflared", proto: "UDP", clients: undefined });
  const host = open([page, datagrams, listenerAt(3000)], { confirm: () => "Kill", pick: (items) => items[0] });
  for (const row of [page, datagrams]) {
    assert.ok(!labels(details([row, ...host.shown()])).includes("Stop process"));
    await host.send({ ...row, type: "rowAction", action: "stop" });
  }
  assert.match(text(details(host.shown())), /keeps a tunnel open/);
  assert.deepEqual([host.prompts, host.kills], [[], []]);
  await host.command("harbour.stopProcess");
  assert.deepEqual(host.picks[0].items.map(({ label }) => label), ["3000"]);
  assert.match(host.picks[0].options.placeHolder, /a forward or a tunnel/);
});

test("a yes no longer counts once the process keeps a tunnel or a forward open", async () => {
  const row = listenerAt(3000);
  for (const extra of [{ tunnel: "ngrok" }, { relay: { kind: "socat", target_port: 80 } }]) {
    const host = open([row], {
      confirm: () => "Kill", scan: () => ({ ts: 43, scan_ms: 1, listening_only: false, conns: [row, listenerAt(4040, extra)] })
    });
    await host.send({ ...row, type: "rowAction", action: "stop" });
    assert.deepEqual([host.prompts.length, host.kills], [1, []], JSON.stringify(extra));
  }
});

test("only text names a tunnel", () => {
  for (const extra of [{ tunnel: 7 }, { tunnel: true }, { internet: {} }, { internet: ["ngrok"] }]) {
    const host = open([listenerAt(9002)]);
    host.publish(listenerAt(3000, extra));
    assert.deepEqual(host.shown().map(({ port }) => port), [9002], JSON.stringify(extra));
  }
});
