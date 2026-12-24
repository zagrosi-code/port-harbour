import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";

const contents = 'export * from "./src/dockerOutput"; export { plainText } from "./src/text";';
const { outputFiles } = buildSync({ stdin: { contents, resolveDir: "." }, bundle: true, write: false, platform: "node" });
const module = { exports: {} };
compileFunction(outputFiles[0].text, ["module", "require"])(module, createRequire(import.meta.url));
const { parseContainers, parseEvent, parseImages, plainText } = module.exports;

const ID = "b7712808b13e19ad124e95e9c1d15b1956377bb31a44890159f34156a8baeaca";
/** What Docker prints for one container. */
const printed = (extra) => ({
  id: ID, name: "shop-web-1", image: "harbour/base:1", state: "running", status: "Up 16 seconds (healthy)",
  ports: "0.0.0.0:18080->80/tcp, [::]:18080->80/tcp", project: "shop", service: "web", ...extra
});
const read = (...containers) => parseContainers(containers.map((container) => JSON.stringify(container)).join("\n") + "\n");
const event = (Action, Attributes = { name: "shop-web-1", image: "harbour/base:1" }) =>
  parseEvent(JSON.stringify({ Type: "container", Action, Actor: { ID, Attributes }, time: 7 }));

test("a container keeps its full ID, its Compose project and service, and its health", () => {
  assert.deepEqual(read(printed()), [{
    id: ID, name: "shop-web-1", image: "harbour/base:1", state: "running", status: "Up 16 seconds (healthy)",
    health: "healthy", project: "shop", service: "web",
    ports: [
      { host_ip: "0.0.0.0", host_port: 18080, container_port: 80, proto: "TCP" },
      { host_ip: "::", host_port: 18080, container_port: 80, proto: "TCP" }
    ]
  }]);
  for (const [status, health] of [
    ["Up 4 seconds (unhealthy)", "unhealthy"], ["Up 4 seconds (health: starting)", "starting"],
    ["Up 2 hours", undefined], ["Up 15 seconds (Paused)", undefined], ["Exited (3) 14 seconds ago", undefined], ["Created", undefined]
  ]) assert.equal(read(printed({ status }))[0].health, health, status);
  const [alone] = read(printed({ project: "", service: "" }));
  assert.deepEqual([alone.project, alone.service], [undefined, undefined]);
});

test("a container that Docker does not name by its full ID is left out, because nothing could be done to it safely", () => {
  for (const id of [ID.slice(0, 12), "", undefined, "--help", ID.toUpperCase(), ID + "0", `${ID} other`, [ID]]) {
    assert.deepEqual(read(printed({ id })), [], String(id));
  }
  assert.equal(read(printed({ id: "short" }), printed()).length, 1);
});

test("published ports are read alone, in ranges and in the older IPv6 form", () => {
  for (const [ports, expected] of [
    ["", []],
    ["9000-9002/tcp, 5432/tcp", [["", null, 9000, "TCP", 3], ["", null, 5432, "TCP"]]],
    ["0.0.0.0:18083-18085->18083-18085/tcp, [::]:18083-18085->18083-18085/tcp",
      [["0.0.0.0", 18083, 18083, "TCP", 3], ["::", 18083, 18083, "TCP", 3]]],
    [":::8080->80/tcp, 127.0.0.1:18086->443/tcp, [::1]:18087->53/udp", [["::", 8080, 80, "TCP"], ["127.0.0.1", 18086, 443, "TCP"], ["::1", 18087, 53, "UDP"]]],
    ["0.0.0.0:80->80/tcp, 0.0.0.0:80->80/tcp", [["0.0.0.0", 80, 80, "TCP"]]]
  ]) {
    assert.deepEqual(read(printed({ ports }))[0].ports.map(({ host_ip, host_port, container_port, proto, count }) =>
      [host_ip, host_port, container_port, proto, ...(count ? [count] : [])]), expected, ports);
  }
});

test("a port that makes no sense is no port, and its address is never more than an IP address", () => {
  for (const ports of [
    "0.0.0.0:99999->80/tcp", "0.0.0.0:0->80/tcp", "0.0.0.0:80->70000/tcp", "0.0.0.0:80-90->80-85/tcp", "0.0.0.0:90-80->90-80/tcp",
    "evil.example:80->80/tcp", "user@127.0.0.1:80->80/tcp", "127.0.0.1/x:80->80/tcp", "80", "x/tcp", "80/sctp"
  ]) assert.deepEqual(read(printed({ ports }))[0].ports, [], ports);
});

test("text from outside becomes one short line that steers nothing", () => {
  assert.equal(plainText("  shop\u001b[31m-web\r\n\tone\u0000 "), "shop [31m-web one");
  assert.equal(plainText("safe\u202Egnp.exe\u2066x\u200F\u2028y"), "safe gnp.exe x y");
  assert.equal(plainText("[Open the docs](command:workbench.action.terminal.new) $(alert)"),
    "[Open the docs] (command:workbench.action.terminal.new) $ (alert)");
  assert.equal(plainText("café 東京 🚢"), "café 東京 🚢");
  assert.equal(plainText("x".repeat(201)), "x".repeat(199) + "…");
  assert.equal(plainText("x".repeat(500), 500).length, 500);
  for (const value of [undefined, null, 7, {}, ["x"]]) assert.equal(plainText(value), "");

  const hostile = "[x](command:y)\u202E\n" + "z".repeat(5000);
  const [container] = read(printed({ name: hostile, image: hostile, status: hostile, state: hostile, project: hostile, service: hostile }));
  const [image] = parseImages(JSON.stringify({ ID, Repository: hostile, Tag: hostile, Size: "1MB" }));
  const happened = event("start", { name: hostile, image: hostile });
  for (const text of [container.name, container.image, container.status, container.state, container.project, container.service,
    image.repository, image.tag, happened.name, happened.image]) {
    assert.match(text, /^\[x\] \(command:y\) z+…$/i);
    assert.ok(text.length <= 200);
  }
});

test("a command that runs in a container is no event, and of an event only a health check's result is kept", () => {
  for (const action of ["exec_create: /bin/sh -c PASSWORD=hunter2 true", "exec_start: /bin/sh -c PASSWORD=hunter2 true", "exec_detach: hunter2", "exec_die"]) {
    assert.equal(event(action), undefined, "every health check runs one, which would push all other events out of the list");
  }
  for (const [action, shown] of [
    ["health_status: healthy", "health_status: healthy"],
    ["health_status: unhealthy", "health_status: unhealthy"],
    ["health_status: PASSWORD=hunter2", "health_status"],
    ["health_status: healthy hunter2", "health_status"],
    ["top: PASSWORD=hunter2", "top"],
    ["start", "start"], ["die", "die"]
  ]) assert.deepEqual(event(action), { type: "container", action: shown, id: ID, name: "shop-web-1", image: "harbour/base:1", time: 7 });
  assert.equal(event("top: hunter2", { name: "web", note: "hunter2" }).image, undefined);
  assert.ok(!JSON.stringify(event("top: hunter2", { name: "web", note: "hunter2" })).includes("hunter2"));
});
