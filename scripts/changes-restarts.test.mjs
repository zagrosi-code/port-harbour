// A server that is back, and another one in its place.
import assert from "node:assert/strict";
import test from "node:test";
import { BLOG, HOUR, NOON, SECOND, SHOP, again, blog, engine, lookOut, published, shop } from "./changes.mjs";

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
