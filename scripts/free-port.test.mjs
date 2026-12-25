// The next free port beside one that is taken. The last tests try real ports, at the addresses of this computer alone.
import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import { BLOG, SHOP, loadModule, openShop, serverOf, until } from "./expected.mjs";
import { flush, frame, listenerAt } from "./extension-host.mjs";

const HOSTS = ["127.0.0.1", "::1"];
const taken = (port, extra) => serverOf(BLOG, port, extra);

/** The shop with this port taken by another project, once a free one has been found. */
async function openTaken(t, port, { expected = {}, rows = [], ...options } = {}) {
  const host = openShop(t, { ...expected, [port]: "Web app" }, options);
  await host.see(taken(port), ...rows);
  await until(() => host.free() !== undefined);
  return host;
}

/** The ports that were tried, in their order. */
const triedPorts = ({ tried }) => [...new Set(tried.map(([, port]) => port))];

/** Lets every trial that is under way come to its end. */
async function settle() {
  for (let i = 0; i < 300; i++) await flush();
}

test("the next port is offered where nobody answers and one can listen", async (t) => {
  const host = await openTaken(t, 3000);
  assert.equal(host.free(), 3001);
  assert.deepEqual(host.tried.map((trial) => trial.join(" ")).sort(), [
    "connect 3001 127.0.0.1", "connect 3001 ::1", "listening 3001 127.0.0.1", "listening 3001 ::1"
  ], "never at the port itself, nor at an address that the network can reach");
  host.publish(taken(3000));
  host.publish(taken(3000));
  await settle();
  assert.equal(host.tried.length, 4, "it is not tried again and again");
});

test("somebody whom no row shows is noticed, whether he answers or only keeps the port", async (t) => {
  const listening = (port, at) => ({ 3001: at === "::1" && "answers", 3002: "answers", 3003: at === "127.0.0.1" && "busy", 3004: at === "::1" && "busy" })[port] || undefined;
  assert.equal((await openTaken(t, 3000, { listening })).free(), 3005);
});

test("a port that gives no answer is nobody's, and an address that this computer lacks is in nobody's way", async (t) => {
  assert.equal((await openTaken(t, 3000, { listening: () => "silent" })).free(), 3001);
  const listening = (port, at) => (at === "::1" ? "nowhere" : port === 3001 ? "busy" : undefined);
  assert.equal((await openTaken(t, 3000, { listening })).free(), 3002);
});

test("a port that somebody lists, expects or was offered already is passed over without a trial", async (t) => {
  const host = await openTaken(t, 3000, {
    rows: [listenerAt(3001), listenerAt(3003, { proto: "UDP", clients: undefined }), taken(4000)], expected: { 3002: "API", 4000: "Admin", 3999: "Docs" }
  });
  await until(() => host.expected().filter(({ free }) => free).length === 2);
  assert.deepEqual(host.expected().map(({ port, free }) => [port, free]), [[3000, 3003], [3002, undefined], [3999, undefined], [4000, 4001]]);
  assert.deepEqual(triedPorts(host), [3003, 4001]);

  const near = openShop(t, { 3000: "Web app", 3001: "API" });
  await near.see(taken(3000), taken(3001));
  await until(() => near.expected().every(({ free }) => free));
  assert.deepEqual(near.expected().map(({ free }) => free), [3002, 3003]);
});

test("a port for the system leads to one above 8000, and none is offered that a browser refuses", async (t) => {
  for (const [port, free] of [[80, 8080], [443, 8443], [1023, 9023], [3305, 3307], [5059, 5062], [6664, 6670], [10079, 10081], [65534, 65535]]) {
    assert.equal((await openTaken(t, port)).free(), free, String(port));
  }
});

test("the search ends, whoever is in the way", async (t) => {
  for (const [port, tried] of [[3000, 20], [65530, 5], [65535, 0]]) {
    const host = openShop(t, { [port]: "Web app" }, { listening: () => "answers" });
    await host.see(taken(port));
    await settle();
    assert.equal(triedPorts(host).length, tried, String(port));
    host.publish(taken(port));
    await settle();
    assert.equal(triedPorts(host).length, tried, "and does not begin anew with every frame");
    assert.equal(host.free(), undefined);
  }
});

test("another port is offered when somebody comes to the free one, and none when the port is not taken any more", async (t) => {
  const host = await openTaken(t, 3000);
  host.publish(taken(3000), listenerAt(3001));
  await until(() => host.free() === 3002);
  host.configure({ expectedPorts: { 3000: "Web app", 3002: "API" } }, SHOP);
  await until(() => host.free() === 3003);
  await host.see(serverOf(SHOP, 3000, { pid: 7 }));
  assert.equal(host.free(), undefined);
});

test("nothing is tried for a port that nobody, the project itself or somebody unknown has", async (t) => {
  const host = openShop(t, { 3000: "Web app", 4000: "API", 5432: "Database" });
  await host.see(serverOf(SHOP, 4000), listenerAt(5432, { process: "postgres" }));
  await settle();
  assert.deepEqual(host.tried, []);
});

test("a watch alone looks for no free port, for nobody would see it", async (t) => {
  const host = openShop(t, { 3000: "Web app" }, { isShown: false, scan: () => frame(taken(3000)), pick: ([first]) => first });
  await host.command("harbour.watchPort");
  await host.see(taken(3000));
  await settle();
  assert.deepEqual([host.children.length, host.tried], [1, []]);
  host.show();
  host.publish(taken(3000));
  await until(() => host.free() === 3001);
});

test("the free port is tried once more before it is copied, and only that number is", async (t) => {
  let isTaken = false;
  const host = await openTaken(t, 3000, { listening: (port) => isTaken && port === 3001 ? "answers" : undefined });
  await host.send({ type: "copyFree", port: 3000 });
  await until(() => host.copied.length === 1);
  assert.deepEqual([host.copied, host.notices.at(-1)], [["3001"], ["status", "Copied 3001"]]);
  assert.ok(host.tried.length > 4);

  isTaken = true;
  await host.send({ type: "copyFree", port: 3000 });
  await until(() => host.copied.length === 2);
  assert.deepEqual([host.copied[1], host.notices.at(-1)], ["3002", ["status", "Copied 3002, because somebody has come to 3001"]]);
  assert.equal(host.free(), 3002);

  for (const port of [undefined, "3000", 3001, 4000, { port: 3000 }]) await host.send({ type: "copyFree", port });
  await settle();
  assert.equal(host.copied.length, 2, "a page can only name a port that is taken");
});

/** A server of this test, which only this computer can reach. Nothing if there is no such address here. */
const listenAt = (host, port = 0) => new Promise((resolve, reject) => {
  const server = net.createServer((socket) => socket.end());
  server.once("error", (err) => (err.code === "EADDRNOTAVAIL" ? resolve(undefined) : reject(err)));
  server.listen({ host, port }, () => resolve(server));
});
const close = (server) => new Promise((resolve) => { server.close(resolve); });

test("a real port is free again as soon as its server has gone, and a trial leaves nothing behind", async () => {
  const { isFree } = await loadModule("src/freePort.ts");
  for (const host of HOSTS) {
    const server = await listenAt(host);
    if (!server) continue;
    const { port } = server.address();
    assert.equal(await isFree(port), false, host);
    await close(server);
    assert.equal(await isFree(port), true, host);
    const next = await listenAt(host, port);
    assert.ok(next, "whoever wants the port can have it");
    await close(next);
  }
});
