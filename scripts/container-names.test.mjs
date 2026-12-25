import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import {
  CONTAINER_ID, changes, container, dockerWith, flush, frame, listener, listenerAt, makeView, openHost, printed
} from "./extension-host.mjs";

const { outputFiles } = buildSync({
  stdin: { contents: 'export { containersAt } from "./src/docker"; export { parseContainers } from "./src/dockerOutput";', resolveDir: "." },
  bundle: true, write: false, platform: "node"
});
const module = { exports: {} };
compileFunction(outputFiles[0].text, ["module", "require"])(module, createRequire(import.meta.url));
const { containersAt, parseContainers } = module.exports;

const OTHER_ID = "0ff5e71d".repeat(8);
const engine = { pid: 900, process: "com.docker.backend", container_engine: "docker" };
/** What Docker's own process listens on for a container published at port 8080. */
const published = listener({ port: 8080, local: "*:8080", ...engine });
const unknown = listener({ port: 8080, local: "*:8080", pid: null, process: "?" });
const yes = (_question, _options, word) => word;
const twoAt = (first, second) => [{ ports: `${first}:8080->80/tcp` }, { ports: `${second}:8080->81/tcp`, id: OTHER_ID, name: "shop-api-1" }];
/** The container and its inner port behind each of these rows, in any order of the scan. */
function behind(rows, containers) {
  const listed = parseContainers(printed(containers.map(container)));
  const [inOrder, turned] = [rows, rows.toReversed()].map((scan) => {
    const found = containersAt(scan, listed);
    return rows.map((row) => found.has(row) ? `${found.get(row).container.name} ${found.get(row).port}` : undefined);
  });
  assert.deepEqual(turned, inOrder);
  return inOrder;
}

/** An open sidebar over these rows and containers. */
async function open(t, rows, containers = [container()], options) {
  const host = openHost({ settings: { docker: true }, docker: dockerWith(containers), ...options });
  t.after(host.deactivate);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(...rows);
  await flush();
  const send = async (message) => { view.webview.send(message); await flush(); };
  return Object.assign(host, { view, send, act: (action, row, extra) => send({ ...row, ...extra, type: "rowAction", action }) });
}
const looks = (host) => host.dockerRuns.filter(([command]) => command === "ps");

test("a listener belongs to the container that publishes its port, on its protocol and address", () => {
  const web = { ports: "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp" };
  const range = { ports: "0.0.0.0:3000-3002->3000-3002/tcp" };
  const two = twoAt("127.0.0.1", "192.0.2.4");
  const families = twoAt("0.0.0.0", "[::]");
  const elsewhere = { local: "[::1]:8080", ipv6: true };
  for (const [row, containers, expected] of [
    [published, [web], "shop-web-1 80"],
    [{ ...published, ipv6: true }, [web], "shop-web-1 80"],
    [{ ...published, local: "[::]:8080", ipv6: true }, [web], "shop-web-1 80"],
    [unknown, [web], "shop-web-1 80"],
    [{ ...published, local: "127.0.0.1:8080" }, two, "shop-web-1 80"],
    [{ ...published, local: "192.0.2.4:8080" }, two, "shop-api-1 81"],
    [{ ...published, local: "[::1]:8080", ipv6: true }, [{ ports: "[::1]:8080->80/tcp" }], "shop-web-1 80"],
    [{ ...published, port: 3002, local: "*:3002" }, [range], "shop-web-1 3002"],
    [{ ...published, proto: "UDP" }, [{ ports: "0.0.0.0:8080->53/udp" }], "shop-web-1 53"],
    // IPv4 and IPv6 can belong to two containers.
    [published, families, "shop-web-1 80"],
    [{ ...published, ipv6: true }, families, "shop-api-1 81"],
    [{ ...unknown, ipv6: true }, families, "shop-api-1 81"],
    // One socket can serve both kinds, while Docker lists only IPv4: Docker Desktop, seen from WSL.
    [{ ...unknown, ipv6: true }, families.slice(0, 1), "shop-web-1 80"],
    [{ ...published, ipv6: true }, families.slice(0, 1), "shop-web-1 80"],
    [{ ...published, ipv6: true }, twoAt("0.0.0.0", "192.0.2.4"), "shop-web-1 80"],
    // No IPv4 socket serves IPv6. This one is another server's, unless an engine has it.
    [unknown, families.slice(1), undefined],
    [published, families.slice(1), "shop-api-1 81"],
    [published, twoAt("[::]", "192.0.2.4"), undefined],
    // An engine may listen on localhost alone when asked for every address, and the other way round.
    [{ ...published, ...elsewhere }, [web], "shop-web-1 80"],
    [{ ...published, container_engine: "lima" }, two.slice(0, 1), "shop-web-1 80"],
    [{ ...published, ...elsewhere }, two, undefined],
    [{ ...unknown, local: "127.0.0.1:8080" }, [web], undefined],
    [{ ...published, port: 3003, local: "*:3003" }, [range], undefined],
    [{ ...published, proto: "UDP" }, [web], undefined],
    [{ ...published, state: "ESTABLISHED" }, [web], undefined],
    [{ ...published, port: 80, local: "*:80" }, [{ ports: "80/tcp" }], undefined],
    [{ ...published, ...elsewhere }, [{ ports: "127.0.0.1:8080->80/tcp, 192.0.2.4:8080->81/tcp" }], undefined],
    // Podman lists ports of stopped containers too, and all of a pod's ports for each container in it.
    [published, [{ ...web, state: "exited", id: OTHER_ID, name: "shop-old-1" }, web], "shop-web-1 80"],
    [published, [{ ...web, state: "exited" }], undefined],
    [published, [{ ...web, state: "paused" }], "shop-web-1 80"],
    [published, [web, { ...web, id: OTHER_ID, name: "shop-api-1" }], undefined],
    // A server of this machine, beside a Docker that runs on another.
    [listener({ port: 8080, local: "*:8080" }), [web], undefined]
  ]) {
    assert.deepEqual(behind([row], containers), [expected], JSON.stringify([row.local, row.port, containers]));
  }
});

test("of several listeners at one port, a container has the one at its own address", () => {
  const [ipv4, ipv6] = [unknown, { ...unknown, ipv6: true }];
  const podman = { pid: 901, process: "gvproxy", container_engine: "podman" };
  const local = { local: "127.0.0.1:8080" };
  const localIpv6 = { ...published, local: "[::1]:8080", ipv6: true };
  const everywhere = [{ ports: "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp" }];
  for (const [rows, containers, expected] of [
    // Seen without rights: Docker and a server of root's, such as nginx, which takes IPv6 alone.
    [[ipv4, ipv6], twoAt("0.0.0.0", "[::]").slice(0, 1), ["shop-web-1 80", undefined]],
    [[ipv4, ipv6], twoAt("0.0.0.0", "[::]").slice(1), [undefined, "shop-api-1 81"]],
    [[ipv4, ipv6], twoAt("0.0.0.0", "[::]"), ["shop-web-1 80", "shop-api-1 81"]],
    // The same nginx beside an engine that listens on localhost alone.
    [[{ ...published, ...local }, ipv6], twoAt("0.0.0.0").slice(0, 1), ["shop-web-1 80", undefined]],
    [[{ ...published, ...local }, ipv6], everywhere, ["shop-web-1 80", undefined]],
    // Either can have it: the one at the very address, or the engine that was refused there.
    [[{ ...published, ...local }, ipv4], twoAt("0.0.0.0").slice(0, 1), [undefined, undefined]],
    // Linux refuses node this address beside a socket that serves IPv4 too.
    [[listener({ port: 8080, ...local }), ipv6], twoAt("0.0.0.0").slice(0, 1), [undefined, undefined]],
    // Two engines: nobody knows which one the docker command talks to.
    [[{ ...published, ...podman }, { ...published, ...local }], twoAt("127.0.0.1").slice(0, 1), [undefined, undefined]],
    [[published, { ...published, ...podman, ...local }], twoAt("0.0.0.0").slice(0, 1), [undefined, undefined]],
    // One engine that listens on localhost alone, for IPv4 and IPv6.
    [[{ ...published, ...local }, localIpv6], twoAt("0.0.0.0").slice(0, 1), ["shop-web-1 80", "shop-web-1 80"]],
    [[{ ...published, ...local }, localIpv6], twoAt("127.0.0.1", "192.0.2.4"), ["shop-web-1 80", undefined]],
    // A server of the user's on localhost, beside Docker Desktop on every address. Macs allow that.
    [[listener({ port: 8080, ...local }), { ...published, ipv6: true }], everywhere, [undefined, "shop-web-1 80"]],
    // What listens elsewhere says nothing about this port, and nor does a connection to it.
    [
      [ipv6, { ...ipv4, port: 3000, local: "*:3000" }, { ...ipv4, proto: "UDP" }, { ...ipv4, state: "ESTABLISHED" }],
      twoAt("0.0.0.0").slice(0, 1), ["shop-web-1 80", undefined, undefined, undefined]
    ]
  ]) {
    assert.deepEqual(behind(rows, containers), expected, JSON.stringify([rows.map(({ local }) => local), containers]));
  }
});

test("a container that publishes thousands of ports takes a few looks at each row, not one for every other row", () => {
  let looks = 0;
  const rows = Array.from({ length: 4000 }, (_, nth) => ({
    ...published, local: `*:${3000 + nth}`, get port() { looks++; return 3000 + nth; }
  }));
  const found = behind(rows, [{ ports: "0.0.0.0:3000-6999->3000-6999/tcp" }]);
  assert.deepEqual([found[0], found.at(-1)], ["shop-web-1 3000", "shop-web-1 6999"]);
  assert.ok(looks < 20 * rows.length, `${looks} looks`);
});

test("a server that shares its port number with a container is not offered as that container", async (t) => {
  const nginx = { ...unknown, ipv6: true };
  const host = await open(t, [unknown, nginx], [container({ ports: "0.0.0.0:8080->80/tcp" })], { confirm: yes });
  await host.act("stopContainer", nginx);
  assert.deepEqual([host.prompts, changes(host)], [[], []]);
  await host.command("harbour.findPort");
  assert.deepEqual(shown(host.picks[0]), [["8080", "Network · shop-web-1 · Container → 80 · Idle"], ["8080", "Network · Process unknown · Idle"]]);
  await host.act("stopContainer", unknown);
  assert.deepEqual(changes(host), [["stop", CONTAINER_ID]]);
});

test("Docker's own process is never stopped, whichever of its rows is asked and whether Docker is shown or not", async (t) => {
  const rows = [
    published,
    listenerAt(5353, { ...engine, proto: "UDP", clients: undefined }),
    listenerAt(6443, { ...engine, container_engine: undefined }),
    listener({ ...engine, container_engine: undefined, state: "ESTABLISHED", remote: "192.0.2.9:443", clients: undefined })
  ];
  for (const docker of [true, false]) {
    const settings = { docker };
    const host = await open(t, rows, [], { settings, confirm: () => "Kill", pick: (items) => items[0] });
    for (const row of rows) for (const action of ["stop", "stopContainer"]) await host.act(action, row);
    await host.command("harbour.stopProcess");
    const closed = openHost({ settings, scan: () => frame(...rows), docker: dockerWith([]), confirm: () => "Kill", pick: (items) => items[0] });
    await closed.command("harbour.stopProcess");
    for (const { prompts, kills, notices } of [host, closed]) {
      assert.deepEqual([prompts, kills, notices], [[], [], [["info", "No listening process can be stopped from here."]]]);
    }
  }
});

test("a yes no longer counts once the process turns out to run containers", async (t) => {
  const row = listener();
  const host = await open(t, [row], [], { confirm: () => "Kill", scan: () => frame(row, listenerAt(9000, { container_engine: "docker" })) });
  await host.act("stop", row);
  assert.deepEqual([host.prompts.length, host.kills], [1, []]);
  assert.match(host.notices[0].join(" "), /^info PID 123 changed/);
});

test("without the scanner's word on engines nothing changes", async (t) => {
  const row = { ...published, container_engine: undefined };
  const host = await open(t, [row], [container()], { confirm: yes, pick: (items) => items[0] });
  await host.act("stopContainer", row);
  assert.deepEqual(host.prompts, []);
  await host.act("stop", row);
  assert.deepEqual(host.kills, [[900, "SIGTERM"]]);
  await host.command("harbour.findPort");
  assert.equal(host.picks[0].items[0].description, "Network · com.docker.backend (900) · Idle");
});

test("only text names an engine", async (t) => {
  for (const container_engine of [7, true, {}, ["docker"]]) {
    const host = await open(t, [{ ...published, container_engine }]);
    assert.ok(host.view.messages.every(({ type }) => type !== "snapshot"), String(container_engine));
  }
});

test("a published port stops its container instead, found by the host and asked about by name", async (t) => {
  for (const row of [published, unknown, listenerAt(8080, { ...engine, proto: "UDP", clients: undefined })]) {
    const ports = row.proto === "UDP" ? "127.0.0.1:8080->53/udp" : "0.0.0.0:8080->80/tcp";
    const host = await open(t, [row], [container({ ports }), container({ id: OTHER_ID, name: "shop-db-1", ports: "" })], { confirm: yes });
    await host.act("stop", row);
    await host.act("stopContainer", row, { id: OTHER_ID, container: OTHER_ID });
    assert.deepEqual(host.prompts.map(([question]) => question), ["Stop container shop-web-1?"]);
    assert.deepEqual([changes(host), host.kills], [[["stop", CONTAINER_ID]], []]);
  }
  const host = await open(t, [published, listenerAt(3000)], [container({ ports: "" })], { confirm: yes });
  await host.act("stopContainer", published);
  await host.act("stopContainer", listenerAt(3000));
  assert.deepEqual([host.prompts, changes(host)], [[], []], "nobody publishes these ports");
});

test("a Docker on another machine names no port of this one and opens none here", async (t) => {
  for (const [endpoint, here] of [
    ["ssh://dev@build.example", false], ["ssh://vagrant@127.0.0.1:2222", false], ["tcp://192.0.2.7:2376", false], ["http://localhost.example:2375", false], ["tcp://[2001:db8::7]:2375", false],
    ["unix:///home/dev/.docker/desktop/docker.sock", true], ["npipe:////./pipe/dockerDesktopLinuxEngine", true],
    ["tcp://localhost:2375", true], ["tcp://127.0.0.1:2375", true], ["tcp://[::1]:2375", true], ["tcp://0.0.0.0:2375", true], ["tcp://[::]:2375", true]
  ]) {
    for (const row of [published, unknown]) {
      const host = await open(t, [row], undefined, { docker: dockerWith([container()], { endpoint }), confirm: yes });
      await host.act("stopContainer", row);
      assert.deepEqual(changes(host), here ? [["stop", CONTAINER_ID]] : [], endpoint);
      await host.send({ type: "containerAction", action: "open", id: CONTAINER_ID, port: 8080 });
      assert.equal(host.executed.length, here ? 1 : 0, endpoint);
      await host.send({ type: "containerAction", action: "restart", id: CONTAINER_ID });
      assert.deepEqual(changes(host).at(-1), ["restart", CONTAINER_ID], "the tab still works there");
    }
  }
  const answers = dockerWith([container()]);
  const docker = (args) => {
    if (args[0] === "context") throw new Error("unknown command: docker context");
    return answers(args);
  };
  const host = await open(t, [published], undefined, { docker, confirm: yes });
  await host.act("stopContainer", published);
  assert.deepEqual(changes(host), [["stop", CONTAINER_ID]], "a docker without contexts runs here");
});

test("a published port opens by what listens inside its container", async (t) => {
  for (const [ports, url] of [
    ["0.0.0.0:8080->80/tcp", "http://localhost:8080"],
    ["0.0.0.0:8080->443/tcp", "https://localhost:8080"],
    ["0.0.0.0:8080->5432/tcp", undefined]
  ]) {
    const host = await open(t, [published], [container({ ports })]);
    await host.act("open", published);
    assert.deepEqual(host.executed.map(([, uri]) => String(uri)), url ? [url] : [], ports);
  }
  const database = listener({ port: 5432, local: "*:5432", ...engine });
  const host = await open(t, [database], [container({ ports: "0.0.0.0:5432->8080/tcp" })]);
  await host.act("open", database);
  assert.equal(host.executed.length, 1);
});

/** Picks by the start of a label, in turn. Anything else closes the list. */
const choose = (...labels) => (items) => {
  const label = labels.shift();
  return label && items.find((item) => item.label.startsWith(label));
};
const shown = ({ items }) => items.map(({ label, description }) => [label, description]);

test("the palette names the container of a port, and offers to stop it", async (t) => {
  const twin = { ...published, ipv6: true, clients: 2 };
  const node = listener();
  const host = await open(t, [published, twin, node], [container()], { pick: choose("8080", "Stop container"), confirm: yes });
  await host.command("harbour.findPort");
  assert.deepEqual(shown(host.picks[0]), [
    ["3000", "Localhost · node (123) · Idle"],
    ["8080", "Network · shop-web-1 · Container → 80 · Connected · 2"]
  ]);
  assert.deepEqual(shown(host.picks[1]), [
    ["Open in browser", "http://localhost:8080"], ["Copy address", "localhost:8080"], ["Watch port", "shop-web-1"],
    ["Stop container", "shop-web-1"]
  ]);
  assert.deepEqual(changes(host), [["stop", CONTAINER_ID]]);

  const stopping = await open(t, [published, node], [container()], { pick: choose("8080"), confirm: yes });
  await stopping.command("harbour.stopProcess");
  assert.deepEqual(shown(stopping.picks[0]).map(([label]) => label), ["3000", "8080"]);
  assert.match(stopping.picks[0].options.placeHolder, /container/);
  assert.deepEqual([stopping.prompts.length, changes(stopping), stopping.kills], [1, [["stop", CONTAINER_ID]], []]);
});

test("the palette says so when Docker is still at work on the container of a port", async (t) => {
  const docker = dockerWith([container()], { change: () => new Promise(() => {}) });
  const host = await open(t, [published], undefined, { docker, pick: choose("8080"), confirm: yes });
  await host.send({ type: "containerAction", action: "restart", id: CONTAINER_ID });
  await host.command("harbour.stopProcess");
  assert.deepEqual([host.prompts.length, changes(host)], [1, [["restart", CONTAINER_ID]]]);
  assert.deepEqual(host.notices, [["info", "Restarting shop-web-1 is still under way."]]);
});

test("the two processes that carry one port for a container are one entry", async () => {
  // Without Docker Desktop, IPv4 and IPv6 have a docker-proxy each.
  const rows = [published, { ...published, pid: 901, ipv6: true }];
  const host = openHost({ settings: { docker: true }, scan: () => frame(...rows), docker: dockerWith([container()]) });
  await host.command("harbour.findPort");
  assert.deepEqual(shown(host.picks[0]), [["8080", "Network · shop-web-1 · Container → 80 · Idle"]]);
});

test("closed, the palette looks at Docker once, briefly, and only for a port that may be a container's", async (t) => {
  const limits = [];
  t.mock.method(AbortSignal, "timeout", (ms) => { limits.push(ms); return new AbortController().signal; });
  const closed = (rows, options) => openHost({ settings: { docker: true }, scan: () => frame(...rows), docker: dockerWith([container()]), ...options });
  const host = closed([published], { pick: choose("8080", "Stop container"), confirm: yes });
  await host.command("harbour.findPort");
  assert.deepEqual([host.children, host.dockerChildren], [[], []], "nothing keeps running");
  assert.equal(looks(host).length, 2, "one for the list, one after the yes");
  assert.ok(limits.includes(5000));
  assert.deepEqual(changes(host), [["stop", CONTAINER_ID]]);

  const unknownOwner = closed([unknown]);
  await unknownOwner.command("harbour.findPort");
  assert.deepEqual(shown(unknownOwner.picks[0]), [["8080", "Network · shop-web-1 · Container → 80 · Idle"]]);

  const plain = closed([listener()]);
  await plain.command("harbour.findPort");
  assert.deepEqual(plain.dockerRuns, []);

  const refuse = () => { throw new Error("Cannot connect to the Docker daemon"); };
  for (const options of [{ docker: refuse }, { settings: { docker: false } }]) {
    const alone = closed([published], options);
    await alone.command("harbour.findPort");
    assert.deepEqual(shown(alone.picks[0]), [["8080", "Network · com.docker.backend (900) · Idle"]]);
    assert.deepEqual(alone.notices, []);
    if (options.settings) assert.deepEqual(alone.dockerRuns, []);
  }

  const look = Promise.withResolvers();
  const turnedOff = closed([published], { docker: () => look.promise });
  const listed = turnedOff.command("harbour.findPort");
  await flush();
  turnedOff.configure({ docker: false });
  look.resolve(printed([container()]));
  await listed;
  assert.deepEqual(shown(turnedOff.picks[0]), [["8080", "Network · com.docker.backend (900) · Idle"]], "turned off during the look");
});

test("a port that passed to another container while the list was open is left alone", async (t) => {
  let containers = [container()];
  const host = await open(t, [published], () => containers, {
    confirm: yes,
    pick: async (items) => {
      if (items[0].label !== "8080") return items.find(({ label }) => label === "Stop container");
      containers = [container({ id: OTHER_ID, name: "shop-web-2" })];
      host.configure({ docker: false });
      host.configure({ docker: true });
      await flush();
      return items[0];
    }
  });
  await host.command("harbour.findPort");
  assert.deepEqual([host.prompts, changes(host)], [[], []]);
  assert.deepEqual(host.notices, [["info", "Port 8080 changed while the list was open. Try again."]]);
});
