import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { container, dockerWith, flush, listener, listenerAt, makeView, openHost, printed } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

const { createElement, text, SocketsTab, containersAt, filterSockets, parseContainers } = loadWebview(`
  export { SocketsTab } from "./inspector/SocketsTab";
  export { filterSockets } from "./inspector/sockets";
  export { containersAt } from "../../src/docker";
  export { parseContainers } from "../../src/dockerOutput";
`);

/** Rows as the scanner sends them. Its own tests read the same cases, for the terminal view. */
const CASES = JSON.parse(readFileSync("rust/tests/listeners.json", "utf8"));
/** Only a listener has clients. */
const rowOf = ({ row }) => listener({ ...row, ...((row.proto || row.state) && { clients: undefined }) });
const WORD = "(Localhost|Network|Internet)";
const engine = { pid: 900, process: "com.docker.backend", container_engine: "docker" };

/** A harbour with an open sidebar. `shown` is what reaches it, and `described` what the palette says of every port. */
async function open(t, rows, { containers = [], ...options } = {}) {
  const host = openHost({ settings: { docker: true }, docker: dockerWith(containers.map(container)), ...options });
  t.after(host.deactivate);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(...rows);
  await flush();
  return Object.assign(host, {
    async send(message) { view.webview.send(message); await flush(); },
    shown: () => view.messages.filter(({ type }) => type === "snapshot").at(-1).data.conns,
    async described() {
      await host.command("harbour.findPort");
      return host.picks.at(-1)?.items.map(({ label, description }) => `${label} ${description}`) ?? [];
    }
  });
}

/** The sidebar over these rows, with the details of the first one above their list. */
function sidebar(conns, containers = []) {
  const page = createElement(SocketsTab, {
    snapshot: { conns }, containers: parseContainers(printed(containers.map(container))), selected: conns[0],
    filterText: "", setFilterText() {}, onSelect() {}
  });
  const [details, list] = text(page).split(/SOCKETS \(\d+\)/);
  return { details, list };
}
const wordIn = (shown, before = "") => new RegExp(before + WORD).exec(shown)?.[1] ?? null;

test("the list, the details and the palette say who can reach a listener", async (t) => {
  for (const each of CASES) {
    const { is, row: { port }, reach } = each;
    const host = await open(t, [rowOf(each)]);
    const { details, list } = sidebar(host.shown());
    assert.equal(wordIn(list), reach, is);
    assert.equal(wordIn(details, "reach"), reach, is);
    const described = await host.described();
    assert.deepEqual(described.map((line) => wordIn(line, `^${port} `)), reach ? [reach] : [], is);
  }
});

test("a page opens wherever the terminal view opens one, at the same address", async (t) => {
  for (const each of CASES) {
    const host = await open(t, [rowOf(each)]);
    await host.send({ ...host.shown()[0], type: "rowAction", action: "open" });
    const opened = host.executed.map(([command, uri]) => [command, String(uri)]);
    assert.deepEqual(opened, each.url ? [["vscode.open", each.url]] : [], each.is);
  }
});

test("a container is as open as Docker and the listener that carries it both are", async (t) => {
  const both = "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp";
  const [own, other] = ["127.0.0.1:8080->80/tcp", "192.0.2.4:8080->80/tcp"];
  for (const [local, ports, reach, extra] of [
    ["*:8080", both, "Network"],
    ["*:8080", own, "Localhost"],
    ["127.0.0.1:8080", both, "Localhost"],
    ["[::1]:8080", "[::1]:8080->80/tcp", "Localhost", { ipv6: true }],
    ["192.0.2.4:8080", other, "Network"],
    // An engine may listen at another address than Docker lists, and then all of them count.
    ["*:8080", `${own}, ${other}`, "Network"],
    ["*:8080", `${other}, ${own}`, "Network"],
    ["*:8080", "", "Network"],
    ["127.0.0.1:8080", own, "Internet", { internet: "ngrok" }]
  ]) {
    const row = listener({ port: 8080, local, ...engine, ...extra });
    const host = await open(t, [row], { containers: [{ ports }] });
    const { details, list } = sidebar(host.shown(), [{ ports }]);
    const [described] = await host.described();
    assert.deepEqual([wordIn(list), wordIn(details, "reach"), wordIn(described)], [reach, reach, reach], `${local} ${ports}`);
  }
});

test("what the network can reach can be listed on its own", () => {
  const rows = {
    own: listener(),
    open: listener({ port: 8000, local: "*:8000" }),
    tunnelled: listenerAt(4000, { internet: "ngrok" }),
    closed: listener({ port: 8080, local: "*:8080", ...engine }),
    datagrams: listener({ port: 5353, local: "*:5353", proto: "UDP", clients: undefined })
  };
  const conns = Object.values(rows);
  const published = containersAt(conns, parseContainers(printed([container({ ports: "127.0.0.1:8080->80/tcp" })])));
  for (const [scope, query, expected] of [
    // The internet comes in through the network.
    ["Network", "", [rows.open, rows.tunnelled]],
    ["All", "network", [rows.open, rows.tunnelled]],
    ["All", "internet", [rows.tunnelled]],
    ["All", "localhost", [rows.own, rows.closed]],
    ["Network", "8000", [rows.open]],
    // Whoever looks for a name does not mean every server here.
    ["All", "host", []]
  ]) assert.deepEqual(filterSockets(conns, published, scope, query), expected, `${scope} ${query}`);
  assert.match(sidebar(conns).details, /AllNetworkForwards/, "the button");
});

test("the details say what stands between a server and others, or which tool opens it", () => {
  const said = (extra, containers) => sidebar([listener(extra)], containers).details;
  assert.match(said({ local: "*:3000" }), /reachNetworkOthers on the network can connect, unless a firewall keeps them out\./);
  assert.match(said({ internet: "cloudflared" }), /reachInternetcloudflared opens it to the internet through a tunnel\./);
  assert.doesNotMatch(said(), /firewall|tunnel|[Kk]eep it local/);
});

test("an open database says how to keep it local", () => {
  const setting = "listen_addresses = 'localhost'";
  const database = listener({ port: 5432, local: "*:5432", framework: "PostgreSQL", keep_local: setting });
  assert.ok(sidebar([database]).details.includes(`Keep it local with ${setting.replaceAll("'", "&#x27;")}.`));

  for (const [ports, hint] of [
    ["0.0.0.0:8080->5432/tcp", "Publish it as 127.0.0.1:8080:5432 to keep it local."],
    ["0.0.0.0:8080->5672/tcp", "Publish it as 127.0.0.1:8080:5672 to keep it local."],
    ["0.0.0.0:8080->9200/tcp", "Publish it as 127.0.0.1:8080:9200 to keep it local."],
    ["0.0.0.0:8080->80/tcp", undefined], ["127.0.0.1:8080->5432/tcp", undefined]
  ]) {
    const { details } = sidebar([listener({ port: 8080, local: "*:8080", ...engine })], [{ ports }]);
    assert.equal(/Publish it as .*? to keep it local\./.exec(details)?.[0], hint, ports);
  }
});

test("a server on IPv4 and IPv6 is one entry of the palette, as open as the more open side", async (t) => {
  const four = listener({ clients: 2 });
  for (const [six, described] of [
    [{ local: "[::1]:3000" }, "3000 Localhost · node (123) · Connected · 2"],
    [{ local: "*:3000" }, "3000 Network · node (123) · Connected · 2"],
    [{ local: "[::1]:3000", internet: "ngrok" }, "3000 Internet · node (123) · Connected · 2"]
  ]) {
    const rows = [four, listener({ ipv6: true, ...six })];
    for (const order of [rows, rows.toReversed()]) assert.deepEqual(await (await open(t, order)).described(), [described]);
  }
});

test("a server is local again once its tunnel has ended", async (t) => {
  const host = await open(t, [listener({ internet: "ngrok" })]);
  assert.equal(wordIn(sidebar(host.shown()).list), "Internet");
  host.publish(listener());
  assert.equal(wordIn(sidebar(host.shown()).list), "Localhost");
  assert.deepEqual(await host.described(), ["3000 Localhost · node (123) · Idle"]);
});

test("only text says how to keep a server local", async (t) => {
  const host = await open(t, [listenerAt(9002)]);
  for (const keep_local of [7, true, {}, ["bind"]]) {
    host.publish(listener({ keep_local }));
    assert.deepEqual(host.shown().map(({ port }) => port), [9002], JSON.stringify(keep_local));
  }
});
