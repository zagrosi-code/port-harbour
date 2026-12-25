// What the picture says in words, to whoever looks or points at it and to whoever hears it.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";
import { label, open, tooltip } from "./scene-keyboard.mjs";

/** Who can reach the server of each vessel, by its words. */
const reaches = (options) => Object.fromEntries(options.map(label).filter((words) => words.startsWith("port "))
  .map((words) => [/^port (\d+)/.exec(words)[1], /, (Localhost|Network|Internet),/.exec(words)?.[1]]));

test("a vessel says who can reach it, as every other view does", async () => {
  const { options, draw, goTo } = await open([
    listener(3000, "node"), listener(3001, "node", { local: "*:3001" }), listener(3002, "node", { local: "192.0.2.4:3002" }),
    listener(3003, "node", { internet: "cloudflared" }), listener(5353, "mDNSResponder", { proto: "UDP", clients: undefined, local: "*:5353" })
  ]);
  assert.deepEqual(reaches(options()), { 3000: "Localhost", 3001: "Network", 3002: "Network", 3003: "Internet", 5353: undefined });
  await goTo("port 3003");
  assert.ok(tooltip(await draw()).includes("Internet"));
});

test("what Docker tells of a port counts for the words of its vessel too", async () => {
  const ports = [{ host_ip: "127.0.0.1", host_port: 80, container_port: 80, proto: "TCP" }];
  const web = { id: "c1", name: "web", image: "nginx:1", state: "running", status: "Up 2 hours", ports };
  const { options, update, draw } = await open([listener(80, "limactl", { local: "*:80", container_engine: "docker" })]);
  assert.deepEqual(reaches(options()), { 80: "Network" });
  await update({ docker: { containers: [web], images: [] } });
  await draw();
  assert.deepEqual(reaches(options()), { 80: "Localhost" }, "Lima turns others away");
});

test("what Docker has just done is in the ticker of the next picture, without any other news", async () => {
  const { frame, update } = await openHarbour().visit({ snapshot: { conns: [listener(3000, "node")] } });
  const ticker = () => /fillText\(  •  (.*?)  •  ,/.exec(frame())?.[1];
  assert.equal(ticker(), undefined);
  const [started, died] = [{ action: "start", name: "web", id: "c1" }, { action: "die", name: "db", id: "c2" }];
  await update({ recentEvents: [started] });
  assert.equal(ticker(), "start web");
  await update({ recentEvents: [died, started] });
  assert.equal(ticker(), "die db  •  start web");
});
