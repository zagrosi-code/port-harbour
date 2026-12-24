// How long a server was up, and when something happened that nobody saw.
import assert from "node:assert/strict";
import test from "node:test";
import { BLOG, HOUR, MINUTE, NOON, SECOND, SHOP, again, blog, lookOut, other, shop } from "./changes.mjs";
import { listenerAt } from "./extension-host.mjs";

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
