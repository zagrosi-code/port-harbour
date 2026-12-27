// The town as the running harbour builds it from its listeners.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";
import { openPaper } from "./scene-paper.mjs";

const at = (month, day, hour) => new Date(2026, month - 1, day, hour, 34);
const processes = (count) => Array.from({ length: count }, (_, i) => listener(3000 + i, `service-${i}`));
/** The light at noon */
const asItIs = (color) => color;

test("every colour is one that a browser knows", async () => {
  const { scene, clock, visit } = openHarbour();
  const { update, frame } = await visit({ snapshot: { conns: [...processes(8), listener(3100, "service-0", { clients: 2 })] } });
  const colors = new Set();
  const days = { "a day in June": [6, 16], Halloween: [10, 31], "New Year's Eve": [12, 31], "New Year's Day": [1, 1] };
  for (const [month, day] of Object.values(days)) {
    for (const [i, weather] of ["clear", "rain", "storm", "fog"].entries()) {
      for (const hour of [0, 5, 12, 17, 19, 22]) {
        clock.date = at(month, day, hour);
        await update({ sceneSettings: { ...scene.defaultSceneSettings(), weather, heatMap: i > 1, networkGraph: i > 2 } });
        for (let j = 0; j < 3; j++) for (const [, color] of frame(700).matchAll(/(?:fill|stroke)Style = (.*)/g)) colors.add(color);
      }
    }
  }
  assert.ok(colors.size > 100);
  const known = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|rgb\(\d+,\d+,\d+\)|rgba\(\d+,\d+,\d+,[\d.]+\)|create(Linear|Radial)Gradient)$/;
  assert.deepEqual([...colors].filter((color) => !known.test(color)), []);
});

test("a town with room to spare has an alley, and a bridge across it", () => {
  const { scene } = openHarbour();
  let bridges = 0;
  for (let count = 1; count <= 24; count++) {
    const front = scene.buildSkyline(processes(count), "mediterranean").filter(({ back }) => !back);
    // The houses fill the quay as far as the palazzo, unless each is as wide as a house gets, and only an alley may part two of them.
    assert.equal(front[0].x, 0);
    const [end, isWidest] = [front.at(-1).x + front.at(-1).width, front.every(({ width }) => width === 151)];
    assert.ok(isWidest ? end < 545 : Math.abs(end - 545) <= front.length / 2, `${count} houses end at ${end}`);
    assert.ok(front.every(({ width }) => width <= 151), `${count} houses stay houses`);
    const gaps = front.slice(1).map(({ x }, i) => x - (front[i].x + front[i].width - 1));
    const alleys = gaps.flatMap((gap, i) => gap ? [[i, gap]] : []);

    const paper = openPaper();
    scene.drawBridge(paper.ctx, front, true, asItIs);
    if (!alleys.length) {
      assert.equal(paper.pixels.size, 0, `no bridge among ${count} houses that stand wall to wall`);
      continue;
    }
    bridges++;
    assert.deepEqual(alleys, [[3, 14]], `the alley among ${count} houses`);
    const columns = [...paper.pixels.keys()].map((spot) => spot % 1000);
    assert.ok(Math.min(...columns) <= front[3].x + front[3].width && Math.max(...columns) >= front[4].x, "from house to house");
    const decor = { bunting: openPaper(), lovers: openPaper() };
    scene.drawBunting(decor.bunting.ctx, front, asItIs);
    scene.drawLovers(decor.lovers.ctx, front, 0, "goldenHour");
    for (const [name, { pixels }] of Object.entries(decor)) assert.notEqual(pixels.size, 0, name);
    // The poles are dark, and Tuesday flies green and yellow.
    assert.deepEqual(new Set(decor.bunting.pixels.values()), new Set(["#241a10", "#5fa371", "#ffde3c"]));
  }
  assert.ok(bridges >= 3, "towns of an ordinary size have one");
});

test("the bridge goes from wall to wall, however high the two houses are", () => {
  const { scene } = openHarbour();
  const steps = new Set();
  for (const busy of [1, 3, 7, 15]) {
    for (let town = 0; town < 40; town++) {
      const house = (i) => Array.from({ length: i < 4 ? busy : 1 }, (_, j) => listener(3000 + 100 * i + j, `town-${town}-${i}`));
      const front = scene.buildSkyline([0, 1, 2, 3, 4, 5].flatMap(house), "mediterranean").filter(({ back }) => !back);
      const [left, right] = front.slice(3);
      const { ctx, pixels } = openPaper();
      scene.drawBridge(ctx, front, true, asItIs);
      scene.drawBunting(ctx, front, asItIs);
      const rows = [...pixels.keys()].map((spot) => Math.floor(spot / 1000));
      if (!rows.length) continue;
      steps.add(Math.abs(left.topY - right.topY));
      assert.ok(Math.min(...rows) >= Math.max(left.topY, right.topY), `roofs at ${left.topY} and ${right.topY}, bridge at ${Math.min(...rows)}`);
    }
  }
  assert.deepEqual([...steps].sort((one, other) => one - other).slice(0, 4), [0, 13, 26, 39], "up to three storeys apart");
});

test("in a harbour of any width every house can be seen, and the bell tower stands clear of the lighthouse", () => {
  const { scene } = openHarbour();
  try {
    for (const width of [170, 230, 300, 440, 640, 1280]) for (let count = 1; count <= 24; count++) {
      scene.setHarbourSize(width, 360);
      // One program listens at two ports, so its house is the cathedral.
      const front = scene.buildSkyline([...processes(count), listener(4000, "service-0")], "mediterranean").filter(({ back }) => !back);
      const what = `${count} programs, ${width} wide`;
      const { x, width: last } = front.at(-1);
      assert.ok(x + last <= scene.townEnd() + front.length / 2 + 1, `${what}: the last house ends at ${x + last}`);
      assert.ok(front[0].isCathedralAnchor && scene.bellTower(front[0]).x > scene.LANTERN.x + 9, what);
    }
  } finally {
    scene.setHarbourSize(640, 360);
  }
});

test("a crane stands over the house of a program that is new, and not over one that only now has room", async () => {
  const { visit } = openHarbour();
  const { update, resize, settle, frame } = await visit({ snapshot: { conns: processes(12) } });
  const cranes = async () => {
    await settle();
    return frame().match(/fillText\(NEW,/g)?.length ?? 0;
  };
  resize(230, 400);
  assert.equal(await cranes(), 0);
  resize(900, 400);
  assert.equal(await cranes(), 0);
  await update({ snapshot: { conns: processes(14) } });
  assert.equal(await cranes(), 2);
});
