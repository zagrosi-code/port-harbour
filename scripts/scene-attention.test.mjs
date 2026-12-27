// The harbour while nobody types in it: it draws less often, and shows the same.
import assert from "node:assert/strict";
import test from "node:test";
import { listener, openHarbour } from "./scene-harness.mjs";

const conns = [listener(3000, "node", { clients: 1 }), listener(9000, "ssh", { clients: 3, forward: { kind: "ssh" } })];

/** Opens a harbour on a display that asks for a picture every 20 milliseconds. */
async function open() {
  const harbour = openHarbour();
  const view = await harbour.visit({ snapshot: { conns } });
  const step = 20;
  const watch = (ms) => {
    const pictures = [];
    for (let passed = 0; passed < ms; passed += step) {
      const picture = view.frame(step);
      if (picture) pictures.push(picture);
    }
    return pictures;
  };
  watch(1000);
  return { ...harbour, ...view, watch };
}

test("without the keyboard on the page the harbour draws less than half as often", async () => {
  const { watch, leavePage, returnToPage } = await open();
  const attended = watch(1000).length;
  assert.equal(attended, 25);
  leavePage();
  assert.ok(watch(1000).length <= attended / 3);
  assert.ok(watch(1000).length >= 6, "often enough to look alive");
  returnToPage();
  assert.equal(watch(1000).length, attended);
});

test("it moves as fast as before, on every display", async () => {
  /** The picture after so many ticks of a display, with a scan now and then. */
  const shown = async (tick, leave) => {
    const { visit, leavePage, returnToPage } = openHarbour();
    const { frame, update } = await visit({ snapshot: { conns } });
    frame(40);
    if (leave) leavePage();
    for (let i = 0; i < 150; i++) {
      if (i % 40 === 0) await update({ snapshot: { conns: [...conns] } });
      frame(tick);
    }
    returnToPage();
    return frame(40);
  };
  for (const hertz of [50, 60, 120]) assert.equal(await shown(1000 / hertz, true), await shown(1000 / hertz, false), `${hertz} Hz`);
});

test("news, a new size and a mouse that moves are answered at once", async () => {
  const { watch, leavePage, update, resize, move, frame, find, settle } = await open();
  leavePage();
  watch(200);
  frame(100);
  assert.equal(frame(20), "", "not yet");
  await update({ snapshot: { conns: [...conns, listener(5432, "postgres")] } });
  assert.notEqual(frame(20), "");

  frame(100);
  assert.equal(frame(20), "");
  assert.match(resize(800, 500), /canvas1\.width = 800[^]*canvas1\.fillRect/, "a canvas is empty after a change of its size, and the browser would show it that way");
  await settle();

  frame(100);
  assert.equal(frame(20), "");
  await move(...find("lighthouse").map((side, i) => side + 2 + (i ? 91 : 0)));
  const pictures = watch(400);
  assert.ok(pictures.length >= 9, `${pictures.length} pictures while the mouse has just moved`);
  assert.match(pictures[0], /lighthouse/);
  watch(3000);
  assert.ok(watch(1000).length <= 7, "a mouse at rest does not keep it busy");
});

test("a picture that is moved sideways is drawn at once, for its words stay in view", async () => {
  const { leavePage, zoomIn, drag, frame } = await open();
  await zoomIn();
  frame(100);
  leavePage();
  // Too soon for another step, even while the mouse moves
  assert.equal(frame(20), "");
  await drag(300, 100, 260, 100);
  assert.notEqual(frame(10), "");
  assert.equal(frame(2), "");
});

test("a resize to the same size leaves the picture alone", async () => {
  const { resize, settle, takeCalls } = await open();
  takeCalls("scenery");
  resize(640, 360);
  await settle();
  assert.deepEqual(takeCalls("scenery"), [], "a canvas forgets its picture when it is given a size");
});

test("a harbour without any height draws nothing until it has some again", async () => {
  const { watch, resize, settle, leavePage } = await open();
  leavePage();
  resize(640, 0);
  await settle();
  assert.deepEqual(watch(1000), [], "browsers throw an error at whoever paints with an empty canvas");
  assert.match(resize(640, 360), /canvas1\.fillRect/, "at once, as after any change of its size");
});

test("a harbour whose size has changed while it was hidden is drawn as soon as it is seen", async () => {
  const { document, frame, resize, leavePage } = await open();
  leavePage();
  frame(100);
  document.hidden = true;
  for (const height of [300, 360]) resize(640, height);
  document.hidden = false;
  assert.notEqual(frame(10), "");
});

test("a hidden harbour draws nothing, with or without the keyboard", async () => {
  const { watch, document, leavePage } = await open();
  document.hidden = true;
  assert.deepEqual(watch(1000), []);
  leavePage();
  assert.deepEqual(watch(1000), []);
});
