import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";

const { outputFiles } = buildSync({ entryPoints: ["src/dockerOutput.ts"], bundle: true, write: false, platform: "node" });
const module = { exports: {} };
compileFunction(outputFiles[0].text, ["module", "require"])(module, createRequire(import.meta.url));
const { parseEvent } = module.exports;

const ID = "b7712808b13e19ad124e95e9c1d15b1956377bb31a44890159f34156a8baeaca";
const event = (Action, Attributes = { name: "shop-web-1", image: "harbour/base:1" }) =>
  parseEvent(JSON.stringify({ Type: "container", Action, Actor: { ID, Attributes }, time: 7 }));

test("an event never tells which command ran in a container, and keeps the result of a health check", () => {
  for (const [action, shown] of [
    ["exec_create: /bin/sh -c PASSWORD=hunter2 true || exit 1", "exec_create"],
    ["exec_start: /bin/sh -c PASSWORD=hunter2 true || exit 1", "exec_start"],
    ["exec_detach: hunter2", "exec_detach"],
    ["exec_die", "exec_die"],
    ["health_status: healthy", "health_status: healthy"],
    ["health_status: unhealthy", "health_status: unhealthy"],
    ["health_status: PASSWORD=hunter2", "health_status"],
    ["health_status: healthy hunter2", "health_status"],
    ["start", "start"], ["die", "die"]
  ]) assert.deepEqual(event(action), { type: "container", action: shown, id: ID, name: "shop-web-1", image: "harbour/base:1", time: 7 });
  assert.equal(event("exec_create: hunter2", { name: "web", execID: "hunter2", note: "hunter2" }).image, undefined);
  assert.ok(!JSON.stringify(event("exec_start: hunter2", { name: "web", execID: "hunter2", note: "hunter2" })).includes("hunter2"));
});
