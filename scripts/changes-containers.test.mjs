// Containers, whose names only Docker knows and tells later.
import assert from "node:assert/strict";
import test from "node:test";
import { HOUR, NOON, SECOND, SHOP, engine, lookOut, other, published, shop } from "./changes.mjs";
import { listenerAt } from "./extension-host.mjs";

/** On Linux a container's port belongs to a process of another user, just like that of a program which root runs. */
const nobody = engine({ pid: null, process: "?", container_engine: undefined });
const web = published("shop-web-1");
const WEB = { project: "shop", container: "shop-web-1" };

test("a container goes by its own name, never by the engine's process", () => {
  const computer = lookOut({ containers: [published("shop-web-1")] });
  computer.stay(30, engine());
  const [stopped] = computer.stay(2);
  assert.deepEqual(stopped, {
    kind: "stopped", port: 8080, server: { project: "shop", container: "shop-web-1" }, at: NOON + 30 * SECOND,
    // The engine's process says nothing about how long the container was up.
    up: { ms: 30 * SECOND, atLeast: true }
  });
  computer.stay(2);
  assert.deepEqual(computer.see(engine()).map(({ kind }) => kind), ["restarted"]);

  const [local, publishedAt] = ["127.0.0.1", { host_port: 8080, container_port: 80, proto: "TCP" }];
  const rows = [engine({ local: "[::1]:8080" }), engine({ local: `${local}:8080`, ipv6: false })];
  for (const order of [rows, rows.toReversed()]) {
    const loopback = lookOut({ containers: [published("shop-web-1", { ports: [{ host_ip: local, ...publishedAt }] })] });
    loopback.stay(5, ...order);
    assert.deepEqual(loopback.stay(2).map(({ server }) => server.container), ["shop-web-1"], "Docker lists only one of its addresses");
  }
});

test("a container that Docker names a moment later has one entry, with its name", () => {
  const computer = lookOut();
  computer.stay(3, other);
  assert.deepEqual(computer.see(other, engine()).map(({ server }) => server), [{ program: "com.docker.backend" }]);
  computer.see(other, engine());
  computer.containers = [published("shop-web-1")];
  const entry = { kind: "started", port: 8080, server: { project: "shop", container: "shop-web-1" }, at: NOON + 3 * SECOND };
  assert.deepEqual(computer.see(other, engine()), [entry]);
  assert.deepEqual(computer.last.changes.length, 1);
  computer.see(other, engine());
  assert.deepEqual(computer.last.changes, [], "nothing new was learnt");
  // Nobody asks Docker while no view is open.
  computer.containers = undefined;
  assert.deepEqual(computer.stay(20, other, engine()), [entry]);
  assert.deepEqual(computer.stay(2, other).at(-1).server, entry.server);

  const late = lookOut();
  late.containers = undefined;
  late.stay(3, other);
  assert.deepEqual(late.stay(600, other, engine()).map(({ server }) => server), [{ program: "com.docker.backend" }]);
  late.containers = [published("shop-web-1")];
  assert.deepEqual(late.see(other, engine()), [entry], "it is the one that came ten minutes ago");
});

test("a name from an old list is put right, and a later change of name is another container", () => {
  const computer = lookOut({ containers: [published("shop-web-1")] });
  computer.stay(30, engine());
  computer.stay(3);
  // Docker's last list still has the old one.
  assert.equal(computer.see(engine()).at(-1).kind, "restarted");
  computer.containers = [published("blog-web-1", { project: "blog" })];
  const names = { server: { project: "blog", container: "blog-web-1" }, previous: { project: "shop", container: "shop-web-1" } };
  const [{ kind, server, previous }, ...more] = computer.see(engine());
  assert.deepEqual([kind, { server, previous }, more], ["replaced", names, []]);

  computer.stay(30, engine());
  computer.containers = [published("shop-web-1")];
  const later = computer.see(engine());
  assert.deepEqual(later.map(({ kind }) => kind), ["replaced", "replaced"]);
  assert.deepEqual(later[1].server, names.previous);
});

test("a list that is older than a container is a guess until the next one, however long that takes", async (t) => {
  const old = published("shop-web-1");
  const label = ({ kind, server }) => `${kind} ${server.container ?? server.program}`;
  /** A container that comes so many seconds after Docker has listed the old one. */
  const arriving = (pause) => {
    const computer = lookOut({ containers: [old] });
    computer.stay(2, other);
    computer.asked = computer.up;
    computer.stay(pause, other);
    return { computer, came: computer.ts, entries: computer.stay(20, other, engine()).map(label) };
  };
  /** Docker lists these now, which the next look goes by. */
  const list = (computer, ...listed) => Object.assign(computer, { containers: listed, asked: computer.up - 500 });

  for (const [listed, expected, pause] of [
    [[published("blog-web-1")], "started blog-web-1", 20], [[], "started com.docker.backend", 20], [[old], "started shop-web-1", 20],
    // Where the computer counts whole seconds, nobody knows which of the two was first.
    [[published("blog-web-1")], "started blog-web-1", 0]
  ]) {
    const { computer, came, entries } = arriving(pause);
    assert.deepEqual(entries, ["started shop-web-1"]);
    list(computer, ...listed);
    const [entry, ...more] = computer.stay(20, other, engine());
    assert.deepEqual([label(entry), entry.at, more], [expected, came, []]);
    list(computer, published("docs-web-1"));
    assert.equal(computer.see(other, engine()).length, 2, "whoever was there has given way");
  }
  await t.test("and says nothing by leaving it out", () => {
    const computer = lookOut({ containers: [old] });
    computer.stay(30, engine());
    list(computer);
    computer.stay(3);
    assert.deepEqual(computer.stay(20, engine()).map(({ kind }) => kind), ["restarted"]);
    list(computer);
    assert.deepEqual(computer.see(engine()).map(label), ["replaced com.docker.backend"], "it has come twenty seconds before that");
  });
});

test("a container that took over while nobody could tell is told as a span", async (t) => {
  const blog = published("blog-web-1", { project: "blog" });
  await t.test("after a time in which nobody looked", () => {
    const computer = lookOut({ containers: [published("shop-web-1")] });
    computer.stay(3, engine());
    computer.pass(HOUR);
    // The scanner answers before Docker does.
    computer.containers = undefined;
    const at = computer.ts;
    assert.deepEqual(computer.see(engine()), []);
    computer.containers = [blog];
    const [{ kind, from, up, ...entry }, ...more] = computer.see(engine());
    assert.deepEqual([kind, from, entry.at, up, more], ["replaced", NOON + 2 * SECOND, at, { ms: 2 * SECOND, atLeast: true }, []]);
  });
  await t.test("after a time in which nobody asked Docker", () => {
    const computer = lookOut({ containers: [published("shop-web-1")] });
    computer.stay(60, engine());
    computer.containers = undefined;
    const from = computer.ts;
    assert.deepEqual(computer.stay(600, engine()), []);
    computer.containers = [blog];
    const at = computer.ts;
    const [entry] = computer.see(engine());
    assert.deepEqual([entry.from, entry.at, entry.up], [from, at, { ms: 59 * SECOND, atLeast: true }]);
  });
  await t.test("unless the same one is still there, or a program without a container came, which everybody saw", () => {
    const computer = lookOut({ containers: [published("shop-web-1")] });
    computer.stay(60, engine());
    computer.containers = undefined;
    computer.stay(600, engine());
    computer.containers = [published("shop-web-1")];
    assert.deepEqual(computer.see(engine()), []);
    computer.containers = undefined;
    computer.stay(600, engine());
    const at = computer.ts;
    const [entry] = computer.see(shop({ port: 8080, local: "*:8080", ipv6: true, started_at: at }));
    assert.deepEqual([entry.kind, entry.from, entry.at, entry.up], ["replaced", undefined, at, { ms: 660 * SECOND, atLeast: true }]);
  });
});

test("a container and a program that Docker does not know are two, whichever of them came first", () => {
  const program = lookOut({ containers: [web] });
  program.stay(30, nobody);
  program.stay(3);
  program.containers = [];
  assert.equal(program.stay(10, nobody)[0].kind, "restarted", "a port can be open before Docker lists it");
  const [{ kind, server, previous }, ...others] = program.stay(5, nobody);
  assert.deepEqual([kind, server, previous, others], ["replaced", {}, WEB, []]);

  const back = lookOut();
  back.stay(30, nobody);
  back.stay(3);
  back.containers = [web];
  assert.deepEqual(back.see(nobody).map((entry) => [entry.kind, entry.server, entry.previous]), [["replaced", WEB, {}]]);

  const unseen = lookOut();
  unseen.stay(3, other);
  const [old] = unseen.stay(3600, other, nobody);
  assert.deepEqual([old.kind, old.server], ["started", {}]);
  unseen.containers = [web];
  const at = unseen.ts;
  assert.deepEqual(unseen.see(other, nobody), [
    old, { kind: "replaced", port: 8080, server: WEB, previous: {}, at, up: { ms: HOUR, atLeast: false } }
  ], "and the old entry stays as it was");
});

test("a container that Docker no longer lists at its port has left it, also if the port was never seen empty", () => {
  for (const containers of [[{ ...web, state: "exited", ports: [] }], []]) {
    const computer = lookOut({ containers: [web] });
    computer.stay(30, nobody);
    const at = computer.ts;
    computer.containers = containers;
    assert.deepEqual(computer.stay(10, nobody).map(({ kind }) => kind), ["restarted"], "it may be about to come back");
    const up = { ms: 30 * SECOND, atLeast: true };
    assert.deepEqual(computer.stay(600, nobody), [{ kind: "replaced", port: 8080, server: {}, previous: WEB, at, up }]);
  }
  const restarting = lookOut({ containers: [web] });
  restarting.stay(30, nobody);
  restarting.containers = [{ ...web, state: "restarting", ports: [] }];
  restarting.see(nobody);
  restarting.containers = [web];
  assert.deepEqual(restarting.see(nobody).map((entry) => [entry.kind, entry.server]), [["restarted", WEB]], "no look saw that");
});

test("a container that seems to be back keeps its name in the log until Docker knows better", () => {
  const local = shop({ port: 8080, local: "*:8080", ipv6: true, started_at: NOON + 65 * SECOND });
  for (const [next, expected] of [[[], ["stopped", WEB, undefined]], [[local], ["replaced", SHOP, WEB]]]) {
    const computer = lookOut({ containers: [web] });
    computer.stay(60, nobody);
    // Whoever has the port now leaves it before anybody can say that Docker does not list them.
    computer.containers = [];
    assert.deepEqual(computer.stay(5, nobody).map(({ kind, server }) => [kind, server]), [["restarted", WEB]]);
    const { kind, server, previous } = computer.stay(5, ...next).at(-1);
    assert.deepEqual([kind, server, previous], expected);
  }
});

test("a container that got another name is still the same", () => {
  const computer = lookOut({ containers: [web] });
  computer.stay(30, nobody);
  computer.containers = [{ ...web, name: "shop-old-1" }];
  assert.deepEqual(computer.see(nobody), []);
  assert.deepEqual(computer.last.renamed.map(({ before, now }) => [before, now].map(({ container }) => container.name)), [["shop-web-1", "shop-old-1"]]);
  assert.deepEqual(computer.stay(2).map(({ server }) => server.container), ["shop-old-1"]);
});

test("where Docker lists several containers at one port, as those of a Podman pod, nobody knows which one it is", () => {
  const pod = [web, published("shop-db-1")];
  const computer = lookOut({ containers: [web] });
  computer.stay(30, nobody);
  computer.containers = pod;
  assert.deepEqual(computer.stay(600, nobody), [], "none of them has left");

  const unclear = lookOut({ containers: pod });
  unclear.stay(3, other);
  unclear.stay(30, other, nobody);
  unclear.containers = [web];
  assert.deepEqual(unclear.see(other, nobody).map(({ kind, server }) => [kind, server]), [["started", WEB]]);
});

test("what one engine leaves out another one can run", () => {
  // The docker command can be told to talk to another engine at any time.
  for (const containers of [[published("docs-web-1", { ports: [] })], []]) {
    const switched = lookOut({ containers: [web] });
    switched.stay(30, nobody);
    Object.assign(switched, { containers, engine: "there" });
    assert.deepEqual(switched.stay(600, nobody), [], "the container runs on");
    Object.assign(switched, { containers: [web], engine: "here" });
    assert.deepEqual(switched.stay(30, nobody), []);
  }

  const late = lookOut();
  late.engine = "there";
  late.stay(3, other);
  late.stay(30, other, nobody);
  Object.assign(late, { containers: [web], engine: "here" });
  assert.deepEqual(late.see(other, nobody).map(({ kind, server }) => [kind, server]), [["started", WEB]], "only this one could know it");
});

test("containers at two addresses of one port stay two while Docker says nothing", () => {
  const [first, second] = ["127.0.0.1", "127.0.0.2"].map((host_ip, nth) => ({
    row: engine({ local: `${host_ip}:8080`, ipv6: false }),
    listed: published(`shop-web-${nth + 1}`, { ports: [{ host_ip, host_port: 8080, container_port: 80, proto: "TCP" }] })
  }));
  const computer = lookOut({ containers: [first.listed, second.listed] });
  computer.stay(30, first.row, second.row);
  computer.containers = undefined;
  assert.deepEqual(computer.stay(30, first.row, second.row), []);
  const stopped = [["stopped", "shop-web-2"]];
  assert.deepEqual(computer.stay(5, first.row).map(({ kind, server }) => [kind, server.container]), stopped);
  computer.containers = [first.listed];
  assert.deepEqual(computer.stay(5, first.row).map(({ kind, server }) => [kind, server.container]), stopped);
});

test("a program whose owner cannot be read for a moment is a container only if Docker lists one there by then", () => {
  const computer = lookOut({ containers: [web] });
  computer.asked = computer.up;
  computer.stay(3, nobody);
  computer.stay(3);
  const local = shop({ port: 8080, local: "*:8080", ipv6: true, started_at: computer.ts });
  const entries = computer.stay(20, local);
  assert.deepEqual(computer.see(nobody), entries, "that list is older than the program");
  assert.deepEqual(computer.see(local), entries);
  Object.assign(computer, { containers: [], asked: undefined });
  assert.deepEqual(computer.stay(3, nobody), entries);
  assert.deepEqual(computer.see(local), entries);
  computer.containers = [web];
  const at = computer.ts;
  const { kind, server, previous, ...entry } = computer.see(nobody).at(-1);
  assert.deepEqual([kind, server, previous, entry.at], ["replaced", WEB, SHOP, at]);
});

test("Docker is asked about whoever came, came back or lost the name, and in the end only once a minute", () => {
  const asks = (computer, frames, ...rows) => Array.from({ length: frames }, () => {
    computer.see(...rows);
    return computer.asks;
  });
  const computer = lookOut();
  computer.stay(3, other);
  assert.deepEqual(asks(computer, 12, other, engine()), [...Array(11).fill(true), false], "a container can be up before Docker lists it");
  computer.containers = [published("shop-web-1")];
  assert.deepEqual(asks(computer, 2, other, engine()), [true, false], "who has just come is asked about once more");
  computer.asked = computer.up - 500;
  computer.see(other);
  assert.deepEqual(asks(computer, 2, other, engine()), [true, true], "another one may have come between two looks");
  computer.asked = undefined;
  assert.deepEqual(asks(computer, 1, other, engine()), [false]);
  computer.containers = undefined;
  const asked = asks(computer, 620, other, engine()).flatMap((isAsking, nth) => isAsking ? nth : []);
  assert.deepEqual(asked, [...Array(21).keys(), ...Array.from({ length: 9 }, (_, nth) => 80 + 60 * nth)], "it may answer again");

  computer.stay(30, other, shop());
  assert.equal(computer.asks, false, "a program that is known is no container");
  assert.equal(asks(computer, 1, other, nobody)[0], true);
  const udp = (port) => listenerAt(port, { proto: "UDP", clients: undefined, pid: null, process: "?" });
  const quiet = lookOut();
  quiet.stay(3, other);
  assert.deepEqual([5353, 5354].map((port) => asks(quiet, 1, other, udp(port))[0]), [false, false], "no entry names who has a UDP port");
});

test("what is learnt about a new server within seconds, or at the very next look, belongs to its arrival", () => {
  // It can take the scanner a moment to find out what runs there and whose it is.
  for (const [looks, pause] of [[4, 0], [1, 11 * SECOND]]) {
    const computer = lookOut();
    computer.stay(3, other);
    const at = computer.ts;
    for (let i = 0; i < looks; i++) {
      computer.see(other, shop({ framework: undefined, started_at: at }));
      computer.pass(pause);
    }
    const entries = computer.see(other, shop({ started_at: at }));
    assert.deepEqual(entries, [{ kind: "started", port: 3000, server: SHOP, at }]);
    computer.stay(10, other, shop({ started_at: at }));
    assert.deepEqual(computer.see(other, shop({ started_at: at, project: "store" })), entries, "it still tells what came");
  }

  const computer = lookOut();
  computer.stay(3, other);
  computer.see(other, engine());
  computer.pass(9 * SECOND + 50);
  computer.containers = [published("shop-web-1")];
  assert.deepEqual(computer.see(other, engine()).map(({ kind, server }) => [kind, server.container]), [["started", "shop-web-1"]]);

  const paused = lookOut();
  paused.containers = [published("shop-web-1")];
  paused.stay(3, other);
  paused.see(other, engine());
  paused.pass(HOUR);
  paused.containers = [published("blog-web-1", { project: "blog" })];
  assert.deepEqual(paused.see(other, engine()).map(({ kind }) => kind), ["started", "replaced"], "an hour later it is another one");

  const silent = lookOut({ containers: [published("shop-web-1")] });
  silent.stay(3, other);
  silent.see(other, engine());
  const from = silent.ts - SECOND;
  silent.pass(HOUR);
  silent.containers = undefined;
  silent.see(other, engine());
  silent.containers = [published("blog-web-1", { project: "blog" })];
  assert.deepEqual(silent.see(other, engine()).map((entry) => [entry.kind, entry.from]), [["started", undefined], ["replaced", from]]);
});

test("a dev server and a container that take turns at a port are two programs", () => {
  // On Linux the process that publishes a port is another user's, so only Docker's list can name it.
  for (const extra of [{}, { pid: null, process: "?", container_engine: undefined }]) {
    const computer = lookOut({ containers: [published("shop-web-1")] });
    const local = (at) => shop({ port: 8080, local: "*:8080", ipv6: true, started_at: at });
    computer.stay(20, local(NOON));
    assert.deepEqual(computer.see(engine(extra)).map(({ kind, server }) => [kind, server.container]), [["replaced", "shop-web-1"]]);
    computer.stay(3, engine(extra));
    assert.deepEqual(computer.see(local(computer.ts)).map(({ kind }) => kind), ["replaced", "replaced"]);
  }
  const young = lookOut({ containers: [published("shop-web-1")] });
  young.stay(3, other);
  young.stay(3, other, shop({ port: 8080, local: "*:8080", ipv6: true, started_at: young.ts }));
  assert.deepEqual(young.see(other, engine()).map(({ kind }) => kind), ["started", "replaced"]);
  // An engine has a known process, so it is somebody else even before Docker says who.
  const computer = lookOut();
  computer.stay(20, shop({ port: 8080, local: "*:8080", ipv6: true }));
  assert.deepEqual(computer.see(engine()).map(({ kind, server }) => [kind, server.program]), [["replaced", "com.docker.backend"]]);
  assert.equal(computer.see(shop({ port: 8080, local: "*:8080", ipv6: true })).length, 2);
});
