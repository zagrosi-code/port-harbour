// Harbours with more vessels than can lie side by side.
import assert from "node:assert/strict";
import test from "node:test";
import { assertEachIsClear, forwards, sail, SAMPLES, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";

for (const [who, conns] of [
  ...[90, 91, 102, 120, 160, 200, 269].map((count) => [`${count} listeners`, town(count)]),
  ...[95, 150].map((count) => [`${count} listeners, mostly forwards,`, forwards(count)])
]) {
  test(`each of ${who} has a vessel with a number to read and to point at`, () => {
    assertEachIsClear(openHarbour().scene, conns);
  });
}

test("no vessel hides the lighthouse, its keeper or his parrot", () => {
  const { scene } = openHarbour();
  for (const conns of [town(39), town(47), town(60), town(90), town(130), town(200), forwards(30), forwards(70)]) {
    for (let frame = 0; frame < 4000; frame += 397) {
      const { paper, hits } = sail(scene, conns, { frame });
      // From the tip of the lighthouse down to where its rocks meet the water
      for (let x = 20; x <= 41; x++) {
        for (let y = 200; y <= 252; y++) {
          const what = `${conns.length} listeners, frame ${frame}, at ${x},${y}`;
          assert.equal(paper.pixels.get(y * 1000 + x), undefined, what);
          assert.equal(scene.hitAt(hits, x, y).shipHit, undefined, what);
        }
      }
    }
  }
});

test("histories do not touch in a crowd, nor cross a number", () => {
  let drawn = 0;
  for (const conns of [town(40), town(60), town(90), town(130), town(200), forwards(60)]) {
    const { scene } = openHarbour();
    const clients = new Map(conns.map((conn, i) => [conn, 1 + i % 3]));
    for (let i = 0; i < 2; i++) scene.recordPortTraffic(clients);
    for (let frame = 0; frame < 4000; frame += 397) {
      const { paper, hits } = sail(scene, conns, { frame });
      const numbers = () => hits.map((hit) => paper.read(hit.conn.port, hit));
      const before = numbers();
      scene.drawSparklines(paper.ctx, null, hits);
      assert.deepEqual(numbers(), before);

      // Two samples are two dots, one at each end.
      const dots = [];
      scene.drawSparklines({ fillRect: (x, y) => dots.push([x, y]) }, null, hits);
      drawn += dots.length;
      const spans = Array.from({ length: dots.length / 2 }, (_, i) => ({ from: dots[2 * i][0], to: dots[2 * i + 1][0], y: dots[2 * i][1] }));
      for (const one of spans) {
        for (const other of spans) {
          if (one === other || Math.abs(one.y - other.y) > 4) continue;
          assert.ok(one.to + 1 < other.from || other.to + 1 < one.from, `${JSON.stringify([one, other])} among ${conns.length}`);
        }
      }
    }
  }
  assert.ok(drawn, "some of them have room for one");
});

test("a harbour of 640 by 360 has room for the words of 77 berths", () => {
  assert.equal(openHarbour().scene.legible(), 77);
});

test("everybody has a place in a harbour that is high and narrow, however few they are", () => {
  const { scene } = openHarbour();
  const yachts = Array.from({ length: 12 }, (_, i) => listener(9000 + i, "ssh", SAMPLES.forward));
  try {
    for (let width = 170; width <= 260; width += 3) for (let height = 360; height <= 900; height += 11) {
      scene.setHarbourSize(width, height);
      for (const count of [4, 5, 6, 7, 8, 12]) for (const { home, port } of sail(scene, yachts.slice(0, count)).hits) {
        assert.ok(home.x > 0 && home.x < width && home.y > 246 && home.y < scene.PIXEL_H, `${port} of ${count} in ${width} by ${height} at ${home.x},${home.y}`);
      }
    }
  } finally {
    scene.setHarbourSize(640, 360);
  }
});
