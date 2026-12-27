// A harbour with few berths: which vessels lie in it, and where.
import assert from "node:assert/strict";
import test from "node:test";
import { missing } from "./berths.mjs";
import { sail, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";

/** The calls that draw the vessel of this listener in the whole view, with what Docker lists. */
async function vesselOf(extra, containers = []) {
  const { visit, takeCalls } = openHarbour();
  const conn = listener(8080, "?", { user: "root", local: "0.0.0.0:8080", ...extra });
  const { frame } = await visit({ snapshot: { conns: [conn] }, docker: { containers, images: [] } });
  takeCalls();
  frame();
  // The first line counts the calls of the scenery, which has more to draw when Docker lists something.
  return takeCalls("vessels").slice(1).join("\n");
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

test("a few vessels lie where the view opens, beside the open inspector", async () => {
  for (const count of [1, 2, 4, 7]) {
    const { scene, visit } = openHarbour();
    const conns = town(count);
    const chosen = [];
    const { resize, frame, click } = await visit({ snapshot: { conns }, onSelect: (key) => chosen.push(key) });
    // What the inspector leaves of a window of 1280 by 720 pixels. The harbour is as high as that, and wider.
    resize(940, 720);
    frame();
    for (const { key, x, w, home } of sail(scene, conns).hits) {
      assert.ok(x >= 42, `${key} hides nothing of the lighthouse`);
      assert.ok((x + w) * 2 <= 940, `${key} is in view, as one of ${count}`);
      await click(home.x * 2, home.y * 2);
      assert.equal(chosen.at(-1), key);
    }
  }
});

test("as long as there are few berths, nobody moves when one more is needed", () => {
  const { scene } = openHarbour();
  const conns = [];
  const expected = [];
  const places = new Map();
  for (let count = 1; count <= 9; count++) {
    if (count % 3) conns.push(listener(3000 + count, "node"));
    else expected.push(missing(3000 + count, "Web app"));
    const { hits } = sail(scene, conns, { expected });
    assert.equal(hits.length, count);
    for (const { key, x, y } of hits) {
      const place = `${x},${y}`;
      assert.equal(place, places.get(key) ?? place, `${key} of ${count}`);
      places.set(key, place);
    }
  }
});
