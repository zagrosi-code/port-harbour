// The town as the running harbour builds it from its listeners.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";

const at = (month, day, hour) => new Date(2026, month - 1, day, hour, 34);
const processes = (count) => Array.from({ length: count }, (_, i) => listener(3000 + i, `service-${i}`));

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
