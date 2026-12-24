import assert from "node:assert/strict";
import test from "node:test";
import { listener } from "./extension-host.mjs";
import { LOOK, NOON, at, blog, openWindow, shop, steady, watching } from "./watches.mjs";

test("a watched port that stops for good is told once, also without a view", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(60, steady, shop());
  assert.deepEqual(host.told(), []);
  await host.see(15, steady);
  assert.deepEqual(host.told(), [], "it may still come back");
  await host.see(LOOK, steady);
  assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:01."]);
  assert.deepEqual(host.offers.at(-1), ["Show Log", "End Watch"]);
  await host.see(3600, steady);
  assert.equal(host.told().length, 1);
  assert.equal(host.panels.length, 0);
});

test("a server that comes back, and another one that takes its place, are told", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(20, steady);
  await host.see(60, steady, shop({ pid: 101 }));
  assert.equal(host.told().length, 1, "after a message a port has to settle for a minute");
  await host.see(LOOK, steady, shop({ pid: 101 }));
  assert.equal(host.told()[1], "shop came back to port 3000 at 12:00.");
  assert.deepEqual(host.offers.at(-1), ["Show Listener", "End Watch"]);

  await host.see(3600, steady, shop({ pid: 101 }));
  await host.see(20, steady, blog());
  assert.equal(host.told()[2], "shop stopped listening on port 3000 at 13:01. blog listens there now.");
  assert.deepEqual(host.offers.at(-1), ["Show Listener", "End Watch"]);
  await host.see(3600, steady, blog());
  await host.see(20, steady);
  assert.equal(host.told()[3], "blog stopped listening on port 3000 at 14:01.");
  await host.see(3600, steady);
  await host.see(20, steady, blog({ pid: 201 }));
  assert.equal(host.told()[4], "blog started listening on port 3000 at 15:02, in place of shop.");
  await host.see(3600, steady, blog({ pid: 201 }));
  await host.see(20, steady, blog({ pid: 300, project: "docs", project_root: "/work/docs" }));
  assert.equal(host.told()[5], "docs started listening on port 3000 at 16:02, in place of shop.");
  assert.equal(host.told().length, 6);
});

test("a quick restart, another process, address or framework of the project is no news", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(LOOK, steady);
  await host.see(60, steady, shop({ pid: 101, started_at: NOON + 10_000 }));
  await host.see(60, steady, shop({ pid: 101, local: "*:3000", ipv6: true }));
  await host.see(60, steady, shop({ pid: 102, framework: "Express" }));
  assert.deepEqual(host.told(), []);
});

test("another app of the repository, or another copy of the project, is another server", async (t) => {
  const app = (project, extra) => shop({ project, ...extra });
  const host = await watching(t, [app("web")]);
  await host.see(20, steady, app("docs", { pid: 101 }));
  assert.deepEqual(host.told(), ["web stopped listening on port 3000 at 12:00. docs listens there now."]);

  const copy = shop({ pid: 101, project_root: "/work/shop-2" });
  const twice = await watching(t, [shop()]);
  await twice.see(20, steady, copy);
  assert.deepEqual(twice.told(), ["shop stopped listening on port 3000 at 12:00. Another shop listens there now."]);
  assert.match(twice.statusBarItem.tooltip, /3000 · shop · Now another Next\.js · shop$/);
  await twice.see(3600, steady, copy);
  await twice.see(20, steady);
  assert.equal(twice.told()[1], "Another shop stopped listening on port 3000 at 13:00.");
  await twice.see(3600, steady);
  await twice.see(20, steady, copy);
  assert.equal(twice.told()[2], "Another shop started listening on port 3000 at 14:00, in place of shop.");
});

test("a server that runs on under another name is still the one that is watched", async (t) => {
  // A package.json that cannot be read for a while leaves the name of the folder.
  const kept = {};
  const renamed = (extra) => shop({ project: "store", ...extra });
  const host = await watching(t, [shop()], { kept });
  await host.see(60, steady, renamed());
  assert.match(host.statusBarItem.tooltip, /3000 · shop · Listening$/);
  await host.see(60, steady, renamed({ pid: 101, started_at: NOON + 70_000 }));
  await host.see(60, steady, shop({ pid: 102, started_at: NOON + 130_000 }));
  host.deactivate();
  for (const server of [renamed({ pid: 103 }), shop({ pid: 104 })]) {
    const reloaded = openWindow(t, { kept });
    await reloaded.see(60, steady, server);
    assert.deepEqual([...host.told(), ...reloaded.told()], []);
    reloaded.deactivate();
  }

  // Whoever has taken its place can get another name, too, and keeps it after a reload.
  const taken = {};
  const other = (extra) => blog({ project: "journal", ...extra });
  const mine = await watching(t, [shop()], { kept: taken });
  await mine.see(20, steady, blog());
  await mine.see(120, steady, other());
  assert.deepEqual(mine.told(), ["shop stopped listening on port 3000 at 12:00. blog listens there now."]);
  assert.match(mine.statusBarItem.tooltip, /3000 · shop · Now Vite · journal$/);
  mine.deactivate();
  const reloaded = openWindow(t, { kept: taken });
  await reloaded.see(60, steady, other());
  assert.deepEqual(reloaded.told(), []);
});

test("a server that changes its name all the time leaves no endless list", async (t) => {
  const kept = {};
  const host = await watching(t, [shop()], { kept });
  for (let i = 0; i < 40; i++) await host.see(LOOK, steady, shop({ project: `shop ${i}` }));
  await host.see(60, steady, shop({ project: "shop 39" }));
  assert.deepEqual(host.told(), []);
  assert.ok(JSON.parse(kept["harbour.watches"]).watches[0].owners.length <= 10);
});

test("a server whose place somebody unknown has taken is told, also if the port was never seen empty", async (t) => {
  const address = { local: "*:3000", ipv6: true };
  const unknown = listener({ ...address, pid: null, process: "?", user: "?" });
  for (const gap of [0, LOOK]) {
    const host = await watching(t, [shop(address)]);
    await host.see(60, steady, shop(address));
    await host.see(gap, steady);
    await host.see(600, steady, unknown);
    assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:01. Another program listens there now."]);
  }
});

test("a message gives the time at which it happened, not that of a later change", async (t) => {
  const host = await watching(t, [shop()]);
  await host.see(20, steady);
  await host.see(65, steady, shop({ pid: 101 }));
  assert.equal(host.told().length, 2);
  // It goes at 12:01, somebody else has the port for a while, and then nobody.
  await host.see(100, steady, blog());
  await host.see(200, steady);
  assert.deepEqual(host.told().slice(2), ["shop stopped listening on port 3000 at 12:01."]);

  // For an hour the first of these listens, for the last seconds before 13:01 the next one, and then the last.
  for (const [first, next, last, expected] of [
    [shop(), undefined, blog(), "shop stopped listening on port 3000 at 13:00. blog listens there now."],
    [shop(), blog(), undefined, "shop stopped listening on port 3000 at 13:00."],
    [blog(), shop(), undefined, "blog stopped listening on port 3000 at 13:00."],
    [blog(), undefined, shop(), "shop came back to port 3000 at 13:01."],
    [undefined, blog(), shop(), "shop came back to port 3000 at 13:01."],
    [undefined, shop(), blog(), "blog started listening on port 3000 at 13:01, in place of shop."]
  ]) {
    const now = (server) => [steady, server].filter(Boolean);
    const moment = next ? LOOK : 2 * LOOK;
    const between = await watching(t, [shop()]);
    await between.see(3650 - moment, ...now(first));
    await between.see(moment, ...now(next));
    await between.see(20, ...now(last));
    assert.equal(between.told().at(-1), expected);
  }
});

test("a message waits a moment for what has not lasted yet, and leaves it out if it does not last", async (t) => {
  const servers = [3000, 3001].map((port) => at(port, shop));
  const host = await watching(t, servers);
  await host.see(2 * LOOK, steady, servers[1]);
  await host.see(2 * LOOK, steady);
  assert.deepEqual(host.told(), []);
  await host.see(60, steady, servers[1]);
  assert.deepEqual(host.told(), ["shop stopped listening on port 3000 at 12:00."]);
});

test("a port that keeps changing is told less and less often, and in the end how it is", async (t) => {
  const host = await watching(t, [shop()]);
  for (let i = 0; i < 60; i++) {
    await host.see(30, steady);
    await host.see(30, steady, shop({ pid: 1000 + i }));
  }
  assert.equal(host.told().length, 1, "for an hour nothing lasted a minute");
  for (let i = 0; i < 12; i++) {
    await host.see(300, steady);
    await host.see(300, steady, shop({ pid: 2000 + i }));
  }
  assert.ok(host.told().length <= 6, `${host.told().length} messages in three hours`);
  await host.see(1200, steady);
  assert.match(host.told().at(-1), /stopped listening/);
});

test("many watched servers that end or change at about the same time make one message", async (t) => {
  const ports = [3000, 3001, 3002, 3003, 3004, 3005];
  const servers = ports.map((port) => at(port, shop, { project: `app${port}`, project_root: `/work/app${port}` }));
  const host = await watching(t, servers);
  await host.see(20, steady);
  assert.deepEqual(host.told(), ["6 watched ports changed. Stopped: app3000 (3000), app3001 (3001), app3002 (3002) and 3 more."]);
  assert.deepEqual(host.offers.at(-1), ["Show Log", "End Watches…"]);

  const four = await watching(t, servers.slice(0, 4));
  await four.see(20, steady);
  assert.deepEqual(four.told(), ["4 watched ports changed. Stopped: app3000 (3000), app3001 (3001), app3002 (3002), app3003 (3003)."]);

  const later = await watching(t, servers.slice(0, 3));
  await later.see(LOOK, steady, servers[1], servers[2]);
  await later.see(LOOK, steady, servers[2]);
  await later.see(60, steady, servers[2], at(3001, blog, { pid: 200 }));
  assert.deepEqual(later.told(), ["2 watched ports changed. Stopped: app3000 (3000). Replaced: app3001 (3001) by blog."]);
});

test("once one port has settled after a message, a message speaks of all that have changed", async (t) => {
  const servers = [3000, 3001, 3002].map((port) => at(port, shop, { project: `app${port}` }));
  const host = await watching(t, servers);
  await host.see(20, steady);
  await host.see(LOOK, steady, servers[0]);
  await host.see(LOOK, steady, servers[0], servers[1]);
  await host.see(120, steady, ...servers);
  assert.deepEqual(host.told().slice(1), ["3 watched ports changed. Back: app3000 (3000), app3001 (3001), app3002 (3002)."]);

  // One of them has just been told about, and the other never.
  const mixed = await watching(t, servers.slice(0, 2));
  await mixed.see(20, steady, servers[1]);
  await mixed.see(65, steady, servers[0], servers[1]);
  assert.equal(mixed.told().length, 2);
  await mixed.see(300, steady);
  assert.deepEqual(mixed.told().slice(2), ["2 watched ports changed. Stopped: app3000 (3000), app3001 (3001)."]);
});

test("a message about several ports names who stopped, and claims that nobody looked only if that is true of all", async (t) => {
  const api = at(4000, shop, { project: "api" });
  const host = await watching(t, [shop(), api]);
  await host.see(20, steady, blog(), api);
  await host.see(3600, steady, blog(), api);
  await host.see(20, steady);
  assert.deepEqual(host.told().slice(1), ["2 watched ports changed. Stopped: blog (3000), api (4000)."]);

  for (const [later, claim] of [[LOOK, ""], [0, " while Port Harbour was not looking"]]) {
    const kept = {};
    const before = await watching(t, [shop(), api], { kept });
    before.deactivate();
    const after = openWindow(t, { kept });
    await after.see(later, steady, api);
    await after.see(20, steady);
    assert.deepEqual(after.told(), [`2 watched ports changed${claim}. Stopped: shop (3000), api (4000).`]);
  }
});

test("a server that goes a moment before others does not wait for them for ever", async (t) => {
  const servers = [3000, 3001, 3002, 3003, 3004, 3005, 3006, 3007].map((port) => at(port, shop));
  const host = await watching(t, servers);
  for (let gone = 1; gone <= servers.length; gone++) await host.see(LOOK, steady, ...servers.slice(gone));
  assert.ok(host.told().length >= 1, "the first has been gone for 35 seconds");
  await host.see(60, steady);
  assert.ok(host.told().length <= 3, `${host.told().length} messages for one event`);
});
