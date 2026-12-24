import assert from "node:assert/strict";
import test from "node:test";
import { HOUR, NOON, SECOND, SHOP, again, engine, lookOut, other, published, shop } from "./changes.mjs";
import { listener, listenerAt } from "./extension-host.mjs";

test("what listens at the first look has no entry, and what comes or goes later has one", () => {
  const computer = lookOut();
  assert.deepEqual(computer.see(other), []);
  assert.deepEqual(computer.chimes, []);
  assert.deepEqual(computer.stay(3, other), []);

  const came = computer.ts;
  const started = { kind: "started", port: 3000, server: SHOP, at: came };
  assert.deepEqual(computer.see(other, shop({ started_at: came })), [started]);
  assert.deepEqual(computer.chimes, [{ port: 3000, opening: true }]);
  computer.stay(89, other, shop({ started_at: came }));
  assert.deepEqual(computer.chimes, []);

  const went = computer.ts;
  assert.deepEqual(computer.see(other), [started], "one frame can miss a server that is still there");
  assert.deepEqual(computer.chimes, []);
  assert.deepEqual(computer.see(other), [
    started, { kind: "stopped", port: 3000, server: SHOP, at: went, up: { ms: 90 * SECOND, atLeast: false } }
  ]);
  assert.deepEqual(computer.chimes, [{ port: 3000, opening: false }]);
  assert.equal(computer.stay(20, other).length, 2);
});

test("IPv4 and IPv6 of one server are one entry, also if one of them comes later or goes first", () => {
  const both = [shop(), shop({ local: "[::1]:3000", ipv6: true })];
  const computer = lookOut();
  computer.stay(3, other);
  assert.equal(computer.see(other, both[0]).length, 1);
  assert.equal(computer.see(other, ...both).length, 1);
  assert.deepEqual(computer.chimes, []);
  assert.equal(computer.stay(3, other, both[1]).length, 1);
  assert.deepEqual(computer.stay(2, other).map(({ kind }) => kind), ["started", "stopped"]);
});

test("a frame that misses listeners for a moment tells nothing", () => {
  const computer = lookOut();
  computer.stay(3, shop(), other);
  for (let i = 0; i < 5; i++) {
    computer.see(other);
    assert.deepEqual(computer.see(shop(), other), []);
    computer.see();
    assert.deepEqual(computer.stay(2, shop(), other), []);
  }
});

test("a running server that changes its address, its label or one of its processes has no entry", () => {
  const computer = lookOut();
  computer.stay(20, shop());
  assert.deepEqual(computer.see(shop({ local: "*:3000", ipv6: true })), []);
  assert.deepEqual(computer.last.renamed, []);
  assert.deepEqual(computer.see(shop({ framework: undefined, project: "store" })), []);
  assert.deepEqual(computer.last.renamed.map(({ before, now }) => [before.row.project, now.row.project]), [["shop", "store"]]);

  const reloader = listenerAt(8000, { pid: 300, framework: "Uvicorn", project_root: "/work/api", started_at: NOON });
  const worker = (pid) => ({ ...reloader, pid, framework: undefined, started_at: computer.ts });
  computer.stay(20, reloader, worker(301));
  assert.equal(computer.stay(20, reloader, worker(302)).filter(({ port, kind }) => port === 8000 && kind !== "started").length, 0);
});

test("a server whose first process ends lives on in the others", () => {
  // Linux names only the lowest number of those that share a socket.
  const computer = lookOut();
  computer.stay(20, shop());
  const left = again(101, NOON - 2 * HOUR);
  assert.deepEqual(computer.stay(5, left, again(102, computer.ts)), []);
  assert.deepEqual(computer.stay(5, left), []);
});

test("programs that share a socket are one server, named after the one that says most", () => {
  // Such as systemd, which opens the socket of a service and keeps it, or a shell that hands its own on.
  const systemd = listener({ pid: 1, process: "systemd", started_at: NOON - 20 * HOUR });
  const service = (at) => [systemd, shop({ started_at: at }), listener({ pid: 300, process: "helper", started_at: at })];
  const computer = lookOut();
  computer.stay(3, other);
  const at = computer.ts;
  const started = { kind: "started", port: 3000, server: SHOP, at };
  for (let i = 0; i < 6; i++) {
    const rows = service(at);
    assert.deepEqual(computer.see(other, ...(i % 2 ? rows : rows.reverse())), [started], "in any order");
  }
  const early = lookOut();
  early.stay(3, ...service(NOON - 3 * HOUR));
  assert.deepEqual(early.stay(2)[0].up, { ms: 3 * HOUR + 3 * SECOND, atLeast: false }, "as old as the service, and not as systemd");

  const plain = [systemd, listener({ pid: 300, process: "helper", started_at: NOON - HOUR })];
  const unknown = lookOut();
  unknown.stay(3, other);
  for (const rows of [plain, plain.toReversed(), plain]) {
    assert.deepEqual(unknown.see(other, ...rows).map(({ server }) => server), [{ program: "systemd" }]);
  }
});

test("two servers at one port do not get mixed up", () => {
  const airplay = listener({ port: 5000, local: "*:5000", pid: 50, process: "ControlCenter", started_at: NOON - 20 * HOUR });
  const flask = (pid, at) => listener({
    port: 5000, local: "127.0.0.1:5000", pid, framework: "Flask", project: "api", project_root: "/work/api", started_at: at
  });
  const computer = lookOut();
  computer.stay(3, airplay);
  const first = flask(60, computer.ts);
  assert.deepEqual(computer.see(airplay, first).map(({ kind }) => kind), ["started"]);
  assert.deepEqual(computer.chimes, [{ port: 5000, opening: true }]);
  computer.stay(90, airplay, first);
  const second = flask(61, computer.ts);
  assert.deepEqual(computer.see(second, airplay).map(({ kind }) => kind), ["started", "restarted"]);
  const gone = computer.stay(90, airplay).at(-1);
  assert.deepEqual([gone.kind, gone.server], ["stopped", { project: "api", program: "Flask" }]);
});

test("a program without a project is known by its name", () => {
  const redis = (pid, at) => listenerAt(6379, { pid, process: "redis-server", framework: "Redis", started_at: at });
  const computer = lookOut();
  computer.stay(3, redis(70, NOON));
  assert.equal(computer.see(redis(71, computer.ts))[0].kind, "restarted");
  const [, { kind, previous }] = computer.stay(70, redis(71, computer.ts)) && computer.see(listenerAt(6379, { pid: 72, process: "node", started_at: computer.ts }));
  assert.deepEqual([kind, previous], ["replaced", { program: "Redis" }]);

  // Two may run on the same thing.
  const script = (pid, at, extra) => listener({ pid, started_at: at, ...extra });
  for (const rows of [[{}, { project_root: "/work/api" }], [{ project_root: "/work/api" }, {}]]) {
    const node = lookOut();
    node.stay(3, script(80, NOON, rows[0]));
    assert.equal(node.see(script(81, node.ts, rows[1]))[0].kind, "replaced");
  }
});

test("an owner that cannot be read for a moment is still the same", () => {
  const nobody = shop({ pid: null, process: "?", framework: undefined, project: undefined, project_root: undefined, started_at: undefined });
  const computer = lookOut();
  computer.stay(20, shop());
  assert.deepEqual(computer.see(nobody), []);
  assert.deepEqual(computer.see(shop()), []);
  computer.stay(3, nobody);
  assert.equal(computer.see(again(101, computer.ts))[0].kind, "restarted");

  // The first frame that shows a new server may not know yet whose it is.
  const fresh = lookOut();
  fresh.stay(3, other);
  assert.deepEqual(fresh.see(other, nobody).map(({ server }) => server), [{}]);
  assert.deepEqual(fresh.see(other, shop()), [{ kind: "started", port: 3000, server: SHOP, at: NOON + 3 * SECOND }]);

  const both = lookOut();
  both.stay(20, shop({ local: "[::1]:3000", ipv6: true }), shop());
  assert.deepEqual(both.see(nobody), [], "one of its addresses is enough");
});

test("a server whose owner stays unread has given way to somebody else's", () => {
  const nobody = listener({ pid: null, process: "?" });
  const computer = lookOut();
  computer.stay(20, shop());
  const at = computer.ts;
  assert.deepEqual(computer.stay(10, nobody), [], "it may be read again");
  assert.deepEqual(computer.stay(20, nobody), [{
    kind: "replaced", port: 3000, server: {}, previous: SHOP, at, up: { ms: 3 * HOUR + 20 * SECOND, atLeast: false }
  }]);

  const slow = lookOut();
  const look = (row) => {
    slow.pass(9050);
    return slow.see(row).map(({ kind }) => kind);
  };
  for (const row of [shop(), shop(), nobody, shop(), nobody]) assert.deepEqual(look(row), [], "one look in ten seconds proves nothing");
  assert.deepEqual(look(nobody), ["replaced"]);

  const missed = lookOut();
  missed.stay(20, shop());
  const gone = missed.ts;
  missed.see();
  assert.deepEqual(missed.stay(20, nobody).map(({ kind, at }) => [kind, at]), [["replaced", gone]]);

  // The last look before the computer slept could not read it either, or missed the server.
  for (const rows of [[nobody], []]) {
    const asleep = lookOut();
    asleep.stay(20, shop());
    const from = asleep.ts;
    asleep.see(...rows);
    asleep.pass(HOUR);
    const back = asleep.ts;
    assert.deepEqual(asleep.stay(20, nobody).map((entry) => [entry.kind, entry.from, entry.at, entry.up]), [
      ["replaced", from, back, { ms: 3 * HOUR + 19 * SECOND, atLeast: true }]
    ]);
  }
});

test("a listener that nobody can name for long, and then a known program, are two", () => {
  for (const containers of [[], undefined]) {
    const computer = lookOut();
    computer.containers = containers;
    computer.stay(30, listener({ pid: null, process: "?" }));
    const [{ kind, previous }] = computer.see(shop());
    assert.deepEqual([kind, previous], ["replaced", {}]);
  }
});

test("a number that the system gives out again is another process", () => {
  const computer = lookOut();
  computer.stay(30, shop());
  assert.equal(computer.see(shop({ started_at: computer.ts }))[0].kind, "restarted");

  const unsure = lookOut();
  unsure.stay(3, other);
  const at = unsure.ts;
  unsure.see(other, shop({ started_at: undefined }));
  assert.deepEqual(unsure.see(other, shop({ started_at: at })).map(({ kind }) => kind), ["started"], "it is the same one if only its start was missing");
});

test("UDP has its chimes and no entries", () => {
  const udp = listenerAt(5353, { proto: "UDP", clients: undefined, pid: 700, process: "Chrome", started_at: NOON - HOUR });
  const computer = lookOut();
  computer.stay(3, other);
  assert.deepEqual(computer.see(other, udp), []);
  assert.deepEqual(computer.chimes, [{ port: 5353, opening: true }]);
  computer.see(other);
  assert.deepEqual(computer.see(other), []);
  assert.deepEqual(computer.chimes, [{ port: 5353, opening: false }]);
});

test("many servers that end at once have an entry each", () => {
  const many = Array.from({ length: 30 }, (_, i) => listenerAt(4000 + i, { pid: 1000 + i, started_at: NOON }));
  const computer = lookOut();
  computer.stay(5, ...many);
  assert.equal(computer.stay(2).filter(({ kind }) => kind === "stopped").length, 30);
});

test("connections and a frame that is published again say nothing", () => {
  const computer = lookOut();
  computer.stay(3, shop());
  const frame = { ts: computer.ts, scan_ms: 1, listening_only: false, conns: [listener({ state: "ESTABLISHED", pid: 100 })] };
  const { changes, chimes } = computer.changes.next(frame, [], computer.up);
  assert.deepEqual([changes, chimes], [[], []]);
  assert.equal(computer.changes.next(frame, [], computer.up), undefined, "a second look at it would count as one more");
  assert.deepEqual(computer.see(shop()), []);
});

test("no entry holds a command line, a host or anything else that has no place in it", () => {
  const secret = "s3cret";
  const tunnel = (extra) => listenerAt(5432, {
    pid: 800, process: "ssh", user: secret, remote: `${secret}:22`, service: secret, project: "ops\u202e\n$(bell)", project_root: "/work/ops",
    forward: { kind: "ssh", target_port: 5432, host: secret }, cmd: `ssh -L 5432:${secret}:5432`, started_at: NOON, ...extra
  });
  const web = published("db-1", { image: `${secret}/web`, ports: [{ host_ip: secret, host_port: 8080, container_port: 80, proto: "TCP" }], command: secret });
  const computer = lookOut({ containers: [web] });
  computer.see(other);
  computer.stay(3, other, tunnel(), engine());
  computer.stay(3, other, tunnel({ pid: 801, started_at: computer.ts }));
  const entries = computer.stay(3, other);
  assert.ok(entries.length >= 3);
  assert.doesNotMatch(JSON.stringify(entries), new RegExp(secret));
  assert.deepEqual(entries.find(({ port }) => port === 5432).server, { project: "ops $ (bell)", program: "ssh" });
});
