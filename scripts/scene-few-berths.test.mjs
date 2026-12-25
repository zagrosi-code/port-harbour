// A harbour with few berths: which vessels lie in it, and where.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";

/** The calls that draw the vessel of this listener in the whole view, with what Docker lists. */
async function vesselOf(extra, containers = []) {
  const { visit, takeCalls } = openHarbour();
  const conn = listener(8080, "?", { user: "root", local: "0.0.0.0:8080", ...extra });
  const { frame } = await visit({ snapshot: { conns: [conn] }, docker: { containers, images: [] } });
  takeCalls();
  frame();
  // The small map comes later, and counts the containers.
  return takeCalls("vessels").join("\n").split(/^over .*$/m)[1];
}

test("a container of a Docker that runs as root has a freighter as soon as Docker lists it", async () => {
  // Linux tells nobody else whose socket it is.
  const hidden = { pid: null, inode: 71 };
  const publishes = (host_port, extra) => [{
    id: "c1", name: "shop-web-1", image: "nginx:1", state: "running", status: "Up 2 hours",
    ports: [{ host_ip: "0.0.0.0", host_port, container_port: 80, proto: "TCP" }], ...extra
  }];
  const freighter = await vesselOf({ pid: 900, container_engine: "docker" });
  const trawler = await vesselOf(hidden);
  assert.notEqual(trawler, freighter);
  assert.equal(await vesselOf(hidden, publishes(8080)), freighter);
  assert.equal(await vesselOf(hidden, publishes(9090)), trawler, "it is not the one at this port");
  assert.equal(await vesselOf(hidden, publishes(8080, { state: "exited" })), trawler, "that one does not run");
  const node = { process: "node" };
  assert.equal(await vesselOf(node, publishes(8080)), await vesselOf(node), "a program that can be seen is no container");
  const marked = { forward: { kind: "marked" }, marked: true };
  assert.equal(await vesselOf({ ...hidden, ...marked }, publishes(8080)), await vesselOf(marked), "what the user has marked stays a yacht");
});
