import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { container, dockerWith, flush, listener, listenerAt, makeView, openHost, printed } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

const {
  createElement, renderToStaticMarkup, SocketsTab, NOT_WEB, containersAt, emptyLabel, filterSockets, parseContainers, rowActions, rowUrl
} = loadWebview(`
  export { SocketsTab } from "./inspector/SocketsTab";
  export { emptyLabel, filterSockets } from "./inspector/sockets";
  export { containersAt } from "../../src/docker";
  export { parseContainers } from "../../src/dockerOutput";
  export { NOT_WEB, rowActions, rowUrl } from "../../src/rows";
`);

/** What the scanner's own tests read too, for the terminal view. */
const shared = (name) => JSON.parse(fs.readFileSync(`rust/tests/${name}.json`, "utf8"));
/** Rows as the scanner sends them. */
const CASES = shared("listeners");
/** Only a listener has clients. */
const rowOf = ({ row }) => listener({ ...row, ...((row.proto || row.state) && { clients: undefined }) });
const WORD = "(Localhost|Network|Internet)";
const engine = { pid: 900, process: "com.docker.backend", container_engine: "docker" };
/** On macOS, this one listens for everyone below port 1024, and turns away whom Docker does not let in. */
const lima = { pid: 901, process: "limactl", container_engine: "colima" };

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
    snapshot: { conns }, containers: parseContainers(printed(containers.map(container))), expected: [], selected: conns[0],
    filterText: "", setFilterText() {}, onSelect() {}
  });
  const [before, after] = renderToStaticMarkup(page).split(/<h2>\d+ ports?<\/h2>/);
  const start = before.indexOf('<div class="selected-socket chosen"');
  assert.ok(start >= 0 && after !== undefined, "the details precede the port count");
  const words = (html) => html.replace(/<[^>]*>/g, "");
  return { controls: words(before.slice(0, start)), details: words(before.slice(start)), list: words(after) };
}
const wordIn = (shown, before = "") => new RegExp(before + WORD).exec(shown)?.[1] ?? null;

test("the list, the details and the palette say who can reach a listener", async (t) => {
  for (const each of CASES) {
    const { is, row: { port }, reach } = each;
    const host = await open(t, [rowOf(each)]);
    const { details, list } = sidebar(host.shown());
    assert.equal(wordIn(list), reach, is);
    assert.equal(wordIn(details, "reach"), reach, is);
    if (!reach || reach === "Localhost") assert.doesNotMatch(details, /network|internet/i, is);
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

test("no page opens where the terminal view offers none, for any port and any name", () => {
  const { no_page_from, no_page_at, https_at } = shared("pages");
  const ports = Array.from({ length: 65535 }, (_, i) => i + 1);
  const opens = (row) => rowActions(row, [row]).includes("open");
  assert.deepEqual([...NOT_WEB].sort(), no_page_from);
  assert.deepEqual(ports.filter((port) => !opens(listenerAt(port))), no_page_at);
  assert.deepEqual(ports.filter((port) => rowUrl(listenerAt(port)).startsWith("https:")), https_at);
});

test("a container is as open as the listener that carries it, unless its engine turns others away", async (t) => {
  const both = "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp";
  const [own, other] = ["127.0.0.1:80->80/tcp", "192.0.2.4:80->80/tcp"];
  for (const [local, ports, reach, extra] of [
    ["*:8080", both, "Network"],
    ["*:8080", "", "Network"],
    ["127.0.0.1:8080", both, "Localhost"],
    ["[::1]:8080", "[::1]:8080->80/tcp", "Localhost", { ipv6: true }],
    ["192.0.2.4:8080", "192.0.2.4:8080->80/tcp", "Network"],
    ["127.0.0.1:8080", both, "Internet", { internet: "ngrok" }],
    // Docker's address can be one inside a virtual machine, or that of a container which is gone.
    ["*:8080", "127.0.0.1:8080->80/tcp", "Network"],
    ["*:8080", "127.0.0.1:8080->80/tcp", "Network", lima],
    ["*:80", own, "Network"],
    ["*:80", own, "Localhost", lima],
    ["*:80", own, "Localhost", { ...lima, container_engine: "rancher desktop" }],
    // On Windows, Rancher Desktop does not use Lima.
    ["*:80", own, "Network", { process: "host-switch.exe", container_engine: "rancher desktop" }],
    ["*:80", other, "Network", lima],
    ["*:80", `${own}, ${other}`, "Network", lima],
    ["*:80", `${other}, ${own}`, "Network", lima]
  ]) {
    const row = listener({ port: Number(local.split(":").at(-1)), local, ...engine, ...extra });
    const host = await open(t, [row], { containers: [{ ports }] });
    const { details, list } = sidebar(host.shown(), [{ ports }]);
    const [described] = await host.described();
    const shown = [wordIn(list), wordIn(details, "reach"), wordIn(described)];
    assert.deepEqual(shown, [reach, reach, reach], `${local} ${ports} ${row.process}`);
  }
});

test("what the network can reach can be listed on its own", () => {
  const rows = {
    own: listener(),
    open: listener({ port: 8000, local: "*:8000" }),
    tunnelled: listenerAt(4000, { internet: "ngrok" }),
    closed: listener({ port: 80, local: "*:80", ...lima }),
    datagrams: listener({ port: 5353, local: "*:5353", proto: "UDP", clients: undefined })
  };
  const conns = Object.values(rows);
  const published = containersAt(conns, parseContainers(printed([container({ ports: "127.0.0.1:80->80/tcp" })])));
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
  assert.match(sidebar(conns).controls, /AllNetworkForwards/, "the button");
});

test("an empty list claims no more than a scan can tell", () => {
  const scanned = { ts: 42, scan_ms: 1, listening_only: true, conns: [listener({ proto: "UDP", local: "*:5353" })] };
  const says = emptyLabel(scanned, "Network", "");
  assert.match(says, /^No TCP port is known to be open to the network\./);
  assert.match(says, /other users.*tunnel/);
  assert.equal(emptyLabel(scanned, "Network", "shop"), "No matching ports");
  for (const scope of ["All", "Network", "Forwards", "Leftover"]) {
    assert.equal(emptyLabel(null, scope, ""), "No scan to show.", scope);
  }
});

test("a server behind a running tunnel is not left over", async (t) => {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "reach-")));
  t.after(() => fs.rmSync(home, { recursive: true }));
  const [here, elsewhere] = ["shop", "old-shop"].map((name) => path.join(home, name));
  for (const folder of [here, elsewhere]) fs.mkdirSync(folder);
  const isLeft = async (extra) => {
    const host = await open(t, [], { folders: [here], home, uptime: 30 * 24 * 3600 });
    host.now = Date.UTC(2026, 5, 16, 12);
    const row = listener({ framework: "Vite", project_root: elsewhere, started_at: host.now - 24 * 3_600_000, ...extra });
    host.publish(row);
    // It waits until the folders have been looked up. The next frame shows what it found.
    await host.command("harbour.tidyUp");
    host.publish(row);
    return host.shown()[0].leftover;
  };
  assert.deepEqual([await isLeft(), await isLeft({ internet: "ngrok" })], [true, undefined]);
  assert.match(emptyLabel({ conns: [] }, "Leftover", ""), /no tunnel opens it/);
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
    const advice = (extra) => {
      const { details } = sidebar([listener({ port: 8080, local: "*:8080", ...engine, ...extra })], [{ ports }]);
      return /Publish it as .*? to keep it local\./.exec(details)?.[0];
    };
    assert.equal(advice(), hint, ports);
    // The tunnel would still lead there.
    assert.equal(advice({ internet: "ngrok" }), undefined, ports);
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
