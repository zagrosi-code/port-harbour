import assert from "node:assert/strict";
import test from "node:test";
import { container, listener, listenerAt } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

const { Changes } = loadWebview(`export { Changes } from "../../src/changes";`);

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const NOON = Date.UTC(2026, 5, 16, 12);

/**
 * A computer that has been up for a day, and somebody who looks at its ports once a second. `see` gives all that has
 * been told so far, without the numbers of the entries, `chimes` what sounded at the last look, and `asks` whether that
 * look has a question for Docker. `containers` is what the `engine` says to somebody who asks shortly before every look,
 * or last did at `asked`. They are missing if it does not answer.
 */
function lookOut({ containers = [], up = 24 * HOUR } = {}) {
  const changes = new Changes();
  const told = new Map();
  const computer = {
    changes, containers, engine: "here", ts: NOON, up, chimes: [],
    pass(ms) { computer.ts += ms; computer.up += ms; },
    /** A frame of these rows, a second after the last one. */
    see(...conns) {
      const { containers, engine, asked = computer.up - 500 } = computer;
      const news = changes.next(
        { ts: computer.ts, scan_ms: 1, listening_only: true, conns }, containers && { containers, engine, asked }, computer.up);
      computer.asks = news.asksDocker;
      computer.last = news;
      computer.chimes = news.chimes;
      for (const change of news.changes) told.set(change.id, change);
      computer.pass(SECOND);
      return [...told.values()].map(({ id, ...change }) => change);
    },
    /** The same rows for so many frames. */
    stay(frames, ...conns) {
      let all;
      for (let i = 0; i < frames; i++) all = computer.see(...conns);
      return all;
    }
  };
  return computer;
}

/** The web server of a project, up for three hours at noon. */
const shop = (extra) => listener({
  pid: 100, framework: "Next.js", project: "shop", project_root: "/work/shop", started_at: NOON - 3 * HOUR, ...extra
});
/** The same server after a restart at this time. */
const again = (pid, at, extra) => shop({ pid, started_at: at, ...extra });
const blog = (extra) => listener({
  pid: 200, framework: "Vite", project: "blog", project_root: "/work/blog", started_at: NOON, ...extra
});
const SHOP = { project: "shop", program: "Next.js" };
const BLOG = { project: "blog", program: "Vite" };
const other = listenerAt(9999, { pid: 9, process: "steady" });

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

test("a server that was there first has been up since its process started", () => {
  const computer = lookOut();
  computer.see(shop());
  computer.stay(2);
  assert.deepEqual(computer.see().at(-1).up, { ms: 3 * HOUR + SECOND, atLeast: false });
});

test("a server that came while nobody looked has been up since its process started, also if the first look after that missed it", () => {
  const computer = lookOut();
  computer.stay(3, shop());
  computer.pass(HOUR);
  computer.see();
  const started = computer.ts - 30 * MINUTE;
  computer.stay(60, again(101, started));
  const { kind, up } = computer.stay(2).at(-1);
  assert.deepEqual([kind, up], ["stopped", { ms: 31 * MINUTE, atLeast: false }]);
});

test("a start that nobody knows, or that is older than the computer, makes the time a minimum", () => {
  for (const started_at of [undefined, NOON - 48 * HOUR, NOON + HOUR]) {
    const computer = lookOut();
    computer.stay(60, shop({ started_at }));
    assert.deepEqual(computer.stay(2).at(-1).up, { ms: 60 * SECOND, atLeast: true });
  }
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

test("what the very first frame missed was there before, and what started since is new", () => {
  const computer = lookOut();
  computer.see();
  const fresh = blog({ port: 5173, local: "127.0.0.1:5173", started_at: computer.ts });
  const daemon = listenerAt(80, { pid: null, process: "?" });
  assert.deepEqual(computer.see(shop(), daemon, fresh), [
    { kind: "started", port: 5173, server: BLOG, at: NOON + SECOND }
  ]);
  assert.deepEqual(computer.chimes, [{ port: 5173, opening: true }]);
});

test("a server that is back within seconds under its project was restarted, which is one entry", async (t) => {
  await t.test("between two frames", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    const at = computer.ts;
    const restarted = { kind: "restarted", port: 3000, server: SHOP, at, up: { ms: 3 * HOUR + 3 * SECOND, atLeast: false }, restarts: 1 };
    assert.deepEqual(computer.see(again(101, at)), [restarted]);
    assert.deepEqual(computer.chimes, [], "the port was never seen closed");
    assert.deepEqual(computer.stay(70, again(101, at)), [restarted]);
  });
  await t.test("after one frame without it", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.see();
    assert.deepEqual(computer.see(again(101, computer.ts)).map(({ kind }) => kind), ["restarted"]);
  });
  await t.test("after it was told that it had stopped", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    const [{ kind, up }] = computer.stay(8);
    assert.equal(kind, "stopped");
    const at = computer.ts;
    assert.deepEqual(computer.see(again(101, at)), [{ kind: "restarted", port: 3000, server: SHOP, at, up, restarts: 1 }]);
    assert.deepEqual(computer.chimes, [{ port: 3000, opening: true }]);
  });
  await t.test("at another address", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    const [restart, ...more] = computer.stay(3, again(101, computer.ts, { local: "*:3000", ipv6: true }));
    assert.equal(restart.kind, "restarted");
    assert.deepEqual(more, []);
  });
  await t.test("even if the same process listens again", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.stay(4);
    assert.deepEqual(computer.see(shop()).map(({ kind }) => kind), ["restarted"]);
  });
});

test("a server that is back later was lost and found", () => {
  const computer = lookOut();
  computer.stay(3, shop());
  computer.stay(12);
  assert.deepEqual(computer.see(again(101, computer.ts)).map(({ kind }) => kind), ["stopped", "started"]);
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

test("another program at the same port is told with both names", async (t) => {
  const up = { ms: 3 * HOUR + 3 * SECOND, atLeast: false };
  await t.test("at once", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    const at = computer.ts;
    assert.deepEqual(computer.see(blog()), [{ kind: "replaced", port: 3000, server: BLOG, previous: SHOP, at, up }]);
    assert.equal(computer.stay(30, blog()).length, 1);
  });
  await t.test("some seconds after the first one had stopped", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    assert.equal(computer.stay(6)[0].kind, "stopped");
    const at = computer.ts;
    assert.deepEqual(computer.see(blog()), [{ kind: "replaced", port: 3000, server: BLOG, previous: SHOP, at, up }]);
  });
  await t.test("later", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.stay(15);
    assert.deepEqual(computer.see(blog()).map(({ kind }) => kind), ["stopped", "started"]);
  });
  await t.test("another app of the same repository", () => {
    const app = (project, extra) => shop({ port: 5173, local: "127.0.0.1:5173", project, project_root: "/work/shop", ...extra });
    const computer = lookOut();
    computer.stay(3, app("web"));
    const [{ kind, server, previous }] = computer.see(app("docs", { pid: 101, started_at: computer.ts }));
    assert.deepEqual([kind, server.project, previous.project], ["replaced", "docs", "web"]);
  });
  await t.test("with another framework in the same project", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    const [{ kind, server, previous }] = computer.see(again(101, computer.ts, { framework: "Storybook" }));
    assert.deepEqual([kind, server.program, previous.program], ["replaced", "Storybook", "Next.js"]);
  });
  await t.test("in the very second look", () => {
    const computer = lookOut();
    computer.see(shop());
    assert.deepEqual(computer.see(blog({ started_at: NOON - HOUR })).map(({ kind }) => kind), ["replaced"]);
  });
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

test("a scanner that stops and starts loses nothing, and what happened meanwhile is told as a span", async (t) => {
  await t.test("without a change", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.pass(HOUR);
    assert.deepEqual(computer.stay(3, shop({ process: "next-server" })), []);
  });
  await t.test("with one of each kind", () => {
    const at = (port, make, extra) => make({ port, local: `127.0.0.1:${port}`, ...extra });
    const computer = lookOut();
    computer.stay(3, at(3000, shop), at(3001, shop), at(3002, shop));
    const from = computer.ts - SECOND;
    computer.pass(HOUR);
    const back = computer.ts;
    const now = [at(3000, shop, { pid: 101, started_at: back - MINUTE }), at(3001, blog), at(3003, blog, { started_at: back - 5 * MINUTE })];
    computer.see(...now);
    const up = { ms: 3 * HOUR + 2 * SECOND, atLeast: true };
    const span = { from, at: back };
    assert.deepEqual(computer.chimes, [], "none of it happens now");
    assert.deepEqual(computer.see(...now).sort((a, b) => a.port - b.port), [
      { kind: "restarted", port: 3000, server: SHOP, ...span, up, restarts: 1 },
      { kind: "replaced", port: 3001, server: BLOG, previous: SHOP, ...span, up },
      { kind: "stopped", port: 3002, server: SHOP, ...span, up },
      { kind: "started", port: 3003, server: BLOG, ...span }
    ]);
    assert.deepEqual(computer.chimes, []);
    // The process has started in that hour, so its time is known.
    computer.stay(2, now[0], now[1]);
    assert.deepEqual(computer.see(now[0], now[1]).at(-1).up, { ms: 5 * MINUTE + 2 * SECOND, atLeast: false });
  });
  await t.test("in the frame that is first after it, or in the one after that", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.pass(HOUR);
    computer.see();
    assert.deepEqual(computer.see(shop()), [], "the first frame of a new scanner can miss listeners, too");
    const from = computer.ts - SECOND;
    computer.pass(HOUR);
    computer.see();
    const at = computer.ts;
    const [{ kind, ...entry }] = computer.see(again(101, at));
    assert.deepEqual([kind, entry.from, entry.at], ["restarted", from, at]);
  });
});

test("what the first look after a gap has missed came during it, unless it has started since", () => {
  const computer = lookOut();
  computer.stay(3, other);
  const from = computer.ts - SECOND;
  computer.pass(HOUR);
  computer.see(other);
  const at = computer.ts;
  const daemon = listenerAt(80, { pid: null, process: "?" });
  const fresh = blog({ port: 5173, local: "127.0.0.1:5173", started_at: at });
  assert.deepEqual(computer.see(other, daemon, shop(), fresh), [
    { kind: "started", port: 80, server: {}, at, from },
    { kind: "started", port: 3000, server: SHOP, at, from },
    { kind: "started", port: 5173, server: BLOG, at }
  ]);
  assert.deepEqual(computer.chimes, [{ port: 5173, opening: true }]);
});

test("ten seconds between two frames, the longest that can be set, are no gap", () => {
  const computer = lookOut();
  for (const rows of [[shop()], [shop()], [], [], []]) {
    computer.see(...rows);
    computer.pass(10 * SECOND);
  }
  const [stopped] = computer.see();
  assert.equal(stopped.from, undefined);
  computer.see(blog());
  assert.equal(computer.see(blog()).length, 2);
});

test("a clock that jumps changes neither what happened nor how long a server was up", () => {
  for (const jump of [HOUR, -HOUR]) {
    for (const isLinux of [true, false]) {
      const computer = lookOut();
      const started = computer.ts;
      computer.see(other);
      computer.stay(60, other, shop({ started_at: started + SECOND }));
      computer.ts += jump;
      // Linux reckons from its clock when a process has started. macOS keeps what it wrote down then.
      const later = shop({ started_at: started + SECOND + (isLinux ? jump : 0) });
      const [first, ...more] = computer.stay(60, other, later);
      assert.equal(first.kind, "started");
      assert.deepEqual(more, []);
      computer.ts += jump;
      const gone = computer.ts;
      const [, stopped] = computer.stay(2, other);
      assert.deepEqual([stopped.at, stopped.from, stopped.up], [gone, undefined, { ms: 120 * SECOND, atLeast: false }]);
      assert.deepEqual(computer.chimes, [{ port: 3000, opening: false }], "somebody was looking");
    }
  }

  const asleep = lookOut();
  asleep.stay(60, other, shop());
  asleep.pass(HOUR);
  asleep.ts -= 2 * HOUR;
  const at = asleep.ts;
  const [entry] = asleep.stay(2, other);
  assert.deepEqual([entry.at, entry.from], [at, undefined], "no span ends before it begins");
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

const engine = (extra) => listener({
  port: 8080, local: "*:8080", ipv6: true, pid: 500, process: "com.docker.backend", container_engine: "docker",
  started_at: NOON - 20 * HOUR, ...extra
});
const published = (name, extra) => container({
  id: name.padEnd(64, "0"), name, project: "shop",
  ports: [{ host_ip: "0.0.0.0", host_port: 8080, container_port: 80, proto: "TCP" }], ...extra
});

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

/** On Linux a container's port belongs to a process of another user, just like that of a program which root runs. */
const nobody = engine({ pid: null, process: "?", container_engine: undefined });
const web = published("shop-web-1");
const WEB = { project: "shop", container: "shop-web-1" };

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

test("a server that crashes again and again has one entry", async (t) => {
  await t.test("back in the next frame", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    const first = computer.ts;
    let entries;
    for (let i = 1; i <= 100; i++) entries = computer.stay(4, again(100 + i, computer.ts));
    assert.deepEqual(entries, [{
      kind: "restarted", port: 3000, server: SHOP, from: first, at: first + 99 * 4 * SECOND,
      up: { ms: 3 * HOUR + 3 * SECOND, atLeast: false }, restarts: 100
    }]);
  });
  await t.test("with a pause each time, until it stays away", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.stay(3);
    const first = computer.ts;
    for (let i = 1; i <= 20; i++) {
      computer.stay(4, again(100 + i, computer.ts));
      computer.stay(3);
    }
    const [entry, ...more] = computer.stay(20);
    assert.deepEqual(more, []);
    assert.deepEqual(entry, {
      kind: "stopped", port: 3000, server: SHOP, from: first, at: first + (19 * 7 + 4) * SECOND,
      up: { ms: 3 * HOUR + 3 * SECOND, atLeast: false }, restarts: 20
    });
  });
  await t.test("as a container, which Docker's list misses for a moment each time", () => {
    const computer = lookOut({ containers: [published("shop-web-1")] });
    computer.stay(30, engine());
    let entries;
    for (let i = 1; i <= 5; i++) {
      computer.containers = [];
      computer.stay(2);
      computer.stay(2, engine());
      computer.containers = [published("shop-web-1")];
      entries = computer.stay(3, engine());
    }
    assert.deepEqual(entries.map(({ kind, restarts, server }) => [kind, restarts, server.container]), [["restarted", 5, "shop-web-1"]]);
  });
  await t.test("and then runs for longer than a minute", () => {
    const computer = lookOut();
    computer.stay(3, shop());
    computer.stay(3, again(101, computer.ts));
    computer.stay(70, again(102, computer.ts));
    const entries = computer.stay(2);
    assert.deepEqual(entries.map(({ kind, restarts, up }) => [kind, restarts, up.ms]), [
      ["restarted", 2, 3 * HOUR + 3 * SECOND], ["stopped", undefined, 70 * SECOND]
    ]);
  });
});

test("a server that takes over from one that was restarted leaves the entry about its restarts", () => {
  // Whether it comes before or after the stop is told.
  for (const pause of [1, 5]) {
    const computer = lookOut();
    computer.stay(3, shop());
    const restarted = computer.stay(20, again(101, computer.ts));
    assert.deepEqual(restarted.map(({ kind, up }) => [kind, up.ms]), [["restarted", 3 * HOUR + 3 * SECOND]]);
    computer.stay(pause);
    const at = computer.ts;
    assert.deepEqual(computer.see(blog()), [
      ...restarted, { kind: "replaced", port: 3000, server: BLOG, previous: SHOP, at, up: { ms: 20 * SECOND, atLeast: false } }
    ]);
  }
});

test("after a cleared log, what happens next has an entry of its own", () => {
  const computer = lookOut();
  computer.stay(3, shop());
  computer.stay(3, again(101, computer.ts));
  computer.changes.forget();
  assert.deepEqual(computer.see(again(102, computer.ts)).map(({ restarts }) => restarts), [1, 1]);
  computer.stay(3);
  computer.changes.forget();
  assert.deepEqual(computer.see(again(103, computer.ts)).at(-1).kind, "started");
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
