import test from "node:test";
import assert from "node:assert/strict";
import { listener, openHarbour } from "./scene-harness.mjs";

const offset = (canvas) => [canvas.style.left, canvas.style.top];
const size = (canvas) => [canvas.style.width, canvas.style.height, canvas.width, canvas.height];

test("the picture fills the height and is drawn for the display it is on", async () => {
  const { window, visit } = openHarbour();
  const { canvas, resize } = await visit();
  assert.deepEqual(size(canvas), ["640px", "360px", 640, 360]);
  window.devicePixelRatio = 2;
  resize(500, 180);
  assert.deepEqual(size(canvas), ["320px", "180px", 640, 360]);
  window.devicePixelRatio = 3;
  resize(500, 270);
  assert.deepEqual(size(canvas), ["480px", "270px", 960, 540], "never more than two pixels per point");
});

test("zoom moves in quarters between a half and three", async () => {
  const { visit } = openHarbour();
  const { canvas, zoomIn, zoomOut } = await visit();
  await zoomIn();
  assert.deepEqual(size(canvas), ["800px", "450px", 800, 450]);
  for (let i = 0; i < 9; i++) await zoomIn();
  assert.deepEqual(size(canvas), ["1920px", "1080px", 1920, 1080]);
  for (let i = 0; i < 12; i++) await zoomOut();
  assert.deepEqual(size(canvas), ["320px", "180px", 320, 180]);
});

test("dragging moves an enlarged picture as far as its edges", async () => {
  const { visit } = openHarbour();
  const { canvas, zoomIn, press, move, release } = await visit();
  for (let i = 0; i < 4; i++) await zoomIn();

  await press(300, 200);
  await move(304, 196);
  assert.deepEqual(offset(canvas), ["0px", "0px"], "a hand is never perfectly still");
  await move(200, 150);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"]);
  assert.equal(canvas.style.cursor, "grabbing");
  await release(200, 150);
  await move(100, 100);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"], "the button is up");

  await press(200, 150);
  await move(190, 130);
  assert.deepEqual(offset(canvas), ["-110px", "-70px"], "continues from where it was");
  await move(-900, -900);
  assert.deepEqual(offset(canvas), ["-640px", "-360px"]);
  await move(900, 900);
  assert.deepEqual(offset(canvas), ["0px", "0px"]);
  await release(900, 900);

  await press(300, 200, 2);
  await move(200, 150);
  assert.deepEqual(offset(canvas), ["0px", "0px"], "only the main button drags");
});

test("dragging centres a picture smaller than its surroundings", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, zoomOut, press, move } = await visit();
  resize(1000, 360);
  await zoomOut();
  await press(300, 200);
  await move(200, 100);
  assert.deepEqual(offset(canvas), ["260px", "45px"]);
});

test("a click goes to the vessel, the princess, the jukebox, then the building", async () => {
  const { scene, takeCalls, visit, find } = openHarbour();
  const { connKey } = scene;
  const log = [];
  scene.audio.prime = () => log.push("prime");
  scene.audio.playHorn = (volume) => log.push(`horn ${volume}`);
  const node = [listener(3000, "node"), listener(3001, "node")];
  const { update, frame, click } = await visit({
    snapshot: { conns: [...node, listener(5432, "postgres")] },
    onSelect: (key) => log.push(key),
    onToggleJukebox: () => log.push("jukebox")
  });
  const clicked = async (x, y) => {
    log.length = 0;
    await click(x, y);
    return log.slice();
  };
  const spotlit = () => {
    takeCalls();
    frame();
    return takeCalls().some((call) => call.endsWith("fill(evenodd)"));
  };
  frame();

  // Two vessels, a quarter of the way in from either side.
  assert.deepEqual(await clicked(140, 260), ["prime", connKey(node[0]), "horn 0.5"]);
  await update({ selectedKey: connKey(node[0]) });
  assert.equal(spotlit(), true, "a chosen vessel stands in the light");

  assert.deepEqual(await clicked(...find("princess")), ["prime"]);
  assert.deepEqual(await clicked(...find("jukebox")), ["prime", "jukebox"]);
  assert.equal(spotlit(), true, "neither of them changes the selection");

  // Past the harbour master, who has the princess's flowers to buy.
  assert.deepEqual(await clicked(400, 200), ["prime", "TCP:127.0.0.1:5432->*:*#5432"]);
  assert.equal(spotlit(), false, "a building does not light up its vessel");
  assert.deepEqual(await clicked(20, 20), ["prime", null]);
});

test("a drag is not a click", async () => {
  const { visit } = openHarbour();
  const selected = [];
  const { frame, press, move, release, click } = await visit({ onSelect: (key) => selected.push(key) });
  frame();
  await press(300, 20);
  await move(320, 20);
  await release(320, 20);
  assert.deepEqual(selected, []);
  await click(320, 20);
  assert.deepEqual(selected, [null]);
});

test("pointing works at any size and records what was discovered", async () => {
  const { visit, find } = openHarbour();
  const { canvas, resize, zoomIn, move, leave, frame, discoveries } = await visit({
    snapshot: { conns: [listener(3000, "node")] }
  });
  frame();
  const lighthouse = find("lighthouse");
  assert.deepEqual(await discoveries(), []);
  await move(273, 262);
  frame();
  assert.deepEqual(await discoveries(), [], "a vessel is not a discovery");
  await move(...lighthouse);
  await leave();
  frame();
  assert.deepEqual(await discoveries(), [], "the pointer left before the next frame");

  resize(640, 720);
  await zoomIn();
  const scale = canvas.clientWidth / 640;
  assert.equal(scale, 2.5);
  await move(...lighthouse.map((n) => n * scale));
  frame();
  frame();
  assert.deepEqual(await discoveries(), ["lighthouse"]);
});

test("frames stop for a hidden view, a pause and a fast display", async () => {
  const { scene, document, takeCalls, visit } = openHarbour();
  const { update, frame, close } = await visit();
  const drawn = (ms) => {
    takeCalls();
    frame(ms);
    return takeCalls().join("\n");
  };
  drawn();
  const moving = drawn();
  assert.notEqual(drawn(), moving);
  assert.equal(drawn(20), "", "at most thirty frames a second");
  assert.notEqual(drawn(20), "");
  document.hidden = true;
  assert.equal(drawn(), "");
  document.hidden = false;

  await update({ sceneSettings: { ...scene.defaultSceneSettings(), paused: true } });
  const still = drawn();
  assert.notEqual(still, "");
  assert.equal(drawn(), still);
  assert.equal(await close(), 0, "nothing keeps running once the view is gone");
});

test("reset brings back the whole picture", async () => {
  const { visit } = openHarbour();
  const { canvas, zoomIn, reset, press, move, release } = await visit();
  for (let i = 0; i < 4; i++) await zoomIn();
  await press(300, 200);
  await move(200, 150);
  await release(200, 150);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"]);
  await reset();
  assert.deepEqual([...size(canvas), ...offset(canvas)], ["640px", "360px", 640, 360, "0px", "0px"]);
});
