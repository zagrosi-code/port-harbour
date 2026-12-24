// Watched ports of containers, whose names only Docker knows.
import assert from "node:assert/strict";
import test from "node:test";
import { container, dockerWith, listenerAt } from "./extension-host.mjs";
import { LOOK, at, openWindow, shop, steady, watching } from "./watches.mjs";

const engine = (extra) => listenerAt(8080, { local: "*:8080", ipv6: true, pid: 900, process: "com.docker.backend", container_engine: "docker", ...extra });
const twin = engine({ ipv6: false });

const blogContainer = container({ id: "b10c".repeat(16), name: "blog-web-1", project: "blog" });

/** A window without a view that watches the container at this port, while Docker lists what `running` gives. */
const watchingContainer = (t, running, options) => watching(t, [engine()], { settings: { docker: true }, docker: dockerWith(running), ...options });
const minute = (text) => text.replace(/\d\d:\d\d/, "hh:mm");

test("a container that gives way to another is told, also if the port was never seen empty", async (t) => {
  for (const gap of [0, LOOK]) {
    let running = [container()];
    const host = await watchingContainer(t, () => running);
    await host.see(300, steady, engine(), twin);
    assert.deepEqual(host.told(), []);
    await host.see(gap, steady);
    running = [blogContainer];
    await host.see(90, steady, engine(), twin);
    assert.deepEqual(host.told().map(minute), ["shop-web-1 stopped listening on port 8080 at hh:mm. blog-web-1 listens there now."]);
  }
});

test("a container that gave way to another before a reload is told without a time", async (t) => {
  const kept = {};
  (await watchingContainer(t, [container()], { kept })).deactivate();
  const after = openWindow(t, { kept, settings: { docker: true }, docker: dockerWith([blogContainer]) });
  await after.see(60, steady, engine(), twin);
  assert.deepEqual(after.told(), ["shop-web-1 stopped listening on port 8080 while Port Harbour was not looking. blog-web-1 listens there now."]);
});

test("whether a container is back is known only once Docker says so", async (t) => {
  const unknown = engine({ pid: null, process: "?", container_engine: undefined });
  const silent = () => { throw new Error("no daemon"); };
  let running = () => [container()];
  const host = await watchingContainer(t, () => running());
  running = () => [];
  await host.see(20, steady);
  assert.deepEqual(host.told().map(minute), ["shop-web-1 stopped listening on port 8080 at hh:mm."]);
  running = silent;
  await host.see(600, steady, unknown);
  assert.equal(host.told().length, 1);
  assert.match(host.statusBarItem.tooltip, /8080 · shop-web-1$/, "nobody can tell who listens there now");
  running = () => [];
  await host.see(100, steady, unknown);
  assert.deepEqual(host.told().slice(1), ["Another program started listening on port 8080 at 12:00, in place of shop-web-1."]);
  running = () => [container()];
  await host.see(140, steady, unknown);
  assert.match(host.told()[2], /^shop-web-1 came back to port 8080 at 12:1\d\.$/);
  assert.equal(host.told().length, 3);

  // After a reload Docker may take a while, too.
  for (const [state, expected] of [
    [{ is: "taken", by: { container: "blog-web-1" } }, "shop-web-1 came back to port 8080 while Port Harbour was not looking."],
    [{ is: "up" }]
  ]) {
    const watch = { port: 8080, name: { container: "shop-web-1" }, owners: [{ kind: "compose", name: "shop" }], told: state };
    running = silent;
    const reloaded = openWindow(t, {
      kept: { "harbour.watches": JSON.stringify({ watches: [watch] }) }, settings: { docker: true }, docker: dockerWith(() => running())
    });
    await reloaded.see(120, steady, engine(), twin);
    assert.deepEqual(reloaded.told(), []);
    running = () => [container()];
    await reloaded.see(90, steady, engine(), twin);
    assert.deepEqual(reloaded.told(), [expected].filter(Boolean));
  }
});

test("a container that Docker no longer lists has stopped, unless the docker command talks to another engine by now", async (t) => {
  const unknown = engine({ pid: null, process: "?", container_engine: undefined });
  for (const [endpoint, expected] of [
    ["unix:///var/run/docker.sock", ["shop-web-1 stopped listening on port 8080 at hh:mm. Another program listens there now."]],
    ["unix:///run/user/1000/docker.sock", []]
  ]) {
    let docker = dockerWith([container()]);
    const host = await watching(t, [unknown], { settings: { docker: true }, docker: (args) => docker(args) });
    await host.see(60, steady, unknown);
    docker = dockerWith([], { endpoint });
    await host.see(300, steady, unknown);
    assert.deepEqual(host.told().map(minute), expected);
  }
});

test("where Docker's engine is stays within the extension", async (t) => {
  const kept = {};
  const docker = dockerWith([container()], { endpoint: "ssh://dev@build.example" });
  const host = await watching(t, [engine()], { settings: { docker: true }, docker, kept });
  host.command("harbour.show");
  await host.see(20, steady, engine(), twin);
  const [{ messages }] = host.panels;
  assert.ok(messages.some(({ type }) => type === "docker_snapshot"));
  assert.doesNotMatch(JSON.stringify([kept, messages, host.notices]), /build\.example/);
});

test("a container that restarts while Docker does not answer has not stopped", async (t) => {
  let running = () => [container()];
  const host = await watchingContainer(t, () => running());
  await host.see(60, steady, engine(), twin);
  running = () => { throw new Error("no daemon"); };
  await host.see(10, steady);
  await host.see(120, steady, engine(), twin);
  assert.deepEqual(host.told(), []);
  running = () => [container()];
  await host.see(120, steady, engine(), twin);
  assert.deepEqual(host.told(), []);
});

test("a container that got another name is still the one that is watched", async (t) => {
  let running = [container({ project: "" })];
  const kept = {};
  const host = await watchingContainer(t, () => running, { kept });
  await host.see(60, steady, engine(), twin);
  running = [container({ project: "", name: "shop-old-1" })];
  await host.see(120, steady, engine(), twin);
  host.deactivate();
  const reloaded = openWindow(t, { kept, settings: { docker: true }, docker: dockerWith(running) });
  await reloaded.see(60, steady, engine(), twin);
  assert.deepEqual([...host.told(), ...reloaded.told()], []);
});

test("a container's port can be watched, and Docker is asked when a container may have come and once a minute", async (t) => {
  let running = [container()];
  const host = openWindow(t, { settings: { docker: true }, docker: dockerWith(() => running), ports: [8080] });
  const asked = () => host.dockerRuns.filter(([command]) => command === "ps").length;
  host.listening = [steady, engine(), twin];
  await host.command("harbour.watchPort");
  assert.deepEqual(host.picks[0].items.map(({ label, description }) => [label, description]), [["8080", "shop-web-1 · shop"], ["9000", "steady"]]);
  await host.see(300, steady, engine(), twin);
  assert.ok(asked() <= 7, `Docker was asked ${asked()} times in five minutes`);
  assert.equal(host.dockerChildren.length, 0, "without a view nothing follows Docker's events");

  await host.see(LOOK, steady);
  await host.see(60, steady, engine(), twin);
  assert.deepEqual(host.told(), [], "a restarted container");
  running = [];
  await host.see(20, steady);
  assert.deepEqual(host.told(), ["shop-web-1 stopped listening on port 8080 at 12:06."]);
  running = [blogContainer];
  await host.see(600, steady, engine(), twin);
  assert.deepEqual(host.told().slice(1), ["blog-web-1 started listening on port 8080 at 12:06, in place of shop-web-1."]);
});

test("a container without a name may be the one that is watched, but no server of a project", async (t) => {
  const kept = {};
  const named = openWindow(t, { kept, settings: { docker: true }, docker: dockerWith([container()]), ports: [8080] });
  named.listening = [steady, engine(), twin];
  await named.command("harbour.watchPort");
  named.deactivate();
  const withoutDocker = openWindow(t, { kept });
  await withoutDocker.see(60, steady, engine(), twin);
  assert.deepEqual(withoutDocker.told(), []);

  const project = await watching(t, [at(8080, shop)]);
  await project.see(20, steady, engine(), twin);
  assert.deepEqual(project.told(), ["shop stopped listening on port 8080 at 12:00. com.docker.backend listens there now."]);
});
