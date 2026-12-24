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
  const { canvas, resize, zoomOut, drag } = await visit();
  resize(1000, 360);
  await zoomOut();
  await drag(300, 200, 200, 100);
  assert.deepEqual(offset(canvas), ["260px", "45px"]);
});

test("zooming out keeps the picture in view", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, zoomIn, zoomOut, drag } = await visit();
  for (let i = 0; i < 4; i++) await zoomIn();
  await drag(900, 900, 0, 0);
  assert.deepEqual(offset(canvas), ["-640px", "-360px"]);
  for (const expected of [["-480px", "-270px"], ["-320px", "-180px"], ["-160px", "-90px"], ["0px", "0px"], ["80px", "45px"]]) {
    await zoomOut();
    assert.deepEqual(offset(canvas), expected);
  }
  for (let i = 0; i < 5; i++) await zoomIn();
  await drag(900, 900, 0, 0);
  resize(1000, 500);
  await zoomIn();
  await zoomOut();
  assert.deepEqual(offset(canvas), ["-640px", "-360px"], "a larger page shows more of the same picture");
});

test("a button released elsewhere ends the drag", async () => {
  const { visit } = openHarbour();
  const selected = [];
  const { canvas, zoomIn, press, move, releaseElsewhere, click } = await visit({ onSelect: (key) => selected.push(key) });
  for (let i = 0; i < 4; i++) await zoomIn();
  await press(300, 200);
  await move(200, 150);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"]);
  releaseElsewhere();
  await move(100, 100);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"]);
  await click(100, 20);
  assert.deepEqual(selected, [null], "the next click counts");
});

test("a click goes to the vessel, the princess, the jukebox, then the building", async () => {
  const { scene, visit, find } = openHarbour();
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
  const spotlit = () => frame().includes("fill(evenodd)");
  frame();

  // Three vessels, the first a sixth of the way in.
  assert.deepEqual(await clicked(96, 260), ["prime", connKey(node[0]), "horn 0.5"]);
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

test("the back row peeks over the roofs and cannot be chosen", async () => {
  const { scene, visit } = openHarbour();
  const conns = [listener(80, "nginx")];
  const selected = [];
  const { frame, click } = await visit({ snapshot: { conns }, onSelect: (key) => selected.push(key) });
  frame();
  const skyline = scene.buildSkyline(conns, "mediterranean");
  const front = skyline.find((b) => !b.back);
  const behind = skyline.find((b) => b.back && b.topY < front.topY);
  await click(behind.x + 10, front.topY - 1);
  await click(behind.x + 10, front.topY + 1);
  assert.deepEqual(selected, [null, scene.connKey(conns[0])]);
});

test("a drag is not a click", async () => {
  const { visit } = openHarbour();
  const selected = [];
  const { frame, drag, click } = await visit({ onSelect: (key) => selected.push(key) });
  frame();
  await drag(300, 20, 320, 20);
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

test("pointing and clicking follow a moved picture", async () => {
  const { scene, visit, find } = openHarbour();
  const selected = [];
  const conn = listener(3000, "node");
  const { zoomIn, drag, move, click, frame, discoveries } = await visit({
    snapshot: { conns: [conn] }, onSelect: (key) => selected.push(key)
  });
  for (let i = 0; i < 4; i++) await zoomIn();
  await drag(300, 200, 260, 0);
  frame();
  const shown = (x, y) => [x * 2 - 40, y * 2 - 200];
  await click(...shown(273, 262));
  assert.deepEqual(selected, [scene.connKey(conn)]);
  await move(...shown(...find("lighthouse")));
  frame();
  assert.deepEqual(await discoveries(), ["lighthouse"]);
});

test("nothing can be pointed at left of the picture", async () => {
  const { visit, find } = openHarbour();
  const { canvas, resize, drag, move, frame, discoveries } = await visit();
  resize(1000, 360);
  await drag(300, 200, 200, 100);
  assert.deepEqual(offset(canvas), ["180px", "0px"]);

  // A bottle drifts in, and most of it is still beyond the edge.
  for (let i = 0; i < 160; i++) frame();
  const [x, y] = find("bottle");
  assert.equal(x, 0);
  await move(180 - 5, y);
  frame();
  assert.deepEqual(await discoveries(), []);
  await move(180, y);
  frame();
  assert.deepEqual(await discoveries(), ["bottle"]);
});

test("a mouse that has left points at nothing, wherever the picture grows", async () => {
  const { visit, find } = openHarbour();
  const { canvas, resize, update, move, leaveMargin, frame, discoveries } = await visit();
  frame();
  const place = find("lighthouse").map((n) => n * 2);
  resize(1200, 460);
  await move(...place);
  assert.ok(parseFloat(canvas.style.left) > place[0], "beside the picture");
  await leaveMargin();
  resize(1200, 720);
  await update({});
  assert.deepEqual(offset(canvas), ["0px", "0px"]);
  frame();
  assert.deepEqual(await discoveries(), []);
  await move(...place);
  frame();
  assert.deepEqual(await discoveries(), ["lighthouse"]);
});

test("frames stop for a hidden view, a pause and a fast display", async () => {
  const { scene, document, visit } = openHarbour();
  const { update, frame, close } = await visit();
  frame();
  const moving = frame();
  assert.notEqual(frame(), moving);
  assert.equal(frame(20), "", "at most thirty frames a second");
  assert.notEqual(frame(20), "");
  document.hidden = true;
  assert.equal(frame(), "");
  document.hidden = false;

  await update({ sceneSettings: { ...scene.defaultSceneSettings(), paused: true } });
  const still = frame();
  assert.notEqual(still, "");
  assert.equal(frame(), still);
  assert.equal(await close(), 0, "nothing keeps running once the view is gone");
});

test("a Docker event is announced once, however often the view updates", async () => {
  const { visit } = openHarbour();
  const { update, frame } = await visit();
  await update({ recentEvents: [{ action: "start", name: "web", id: "c1" }] });
  assert.match(frame(1000), /START web/);
  await update({ snapshot: { conns: [] } });
  const later = frame(1500);
  assert.doesNotMatch(later, /START web/);
  assert.equal(later.match(/= #00f5ff/g).length, 1, "one ship brings the container");
});

test("a Docker notice goes with the view that showed it, while its ship sails on", async () => {
  const { visit } = openHarbour();
  const { update, frame, close } = await visit();
  await update({ recentEvents: [{ action: "start", name: "web", id: "c1" }] });
  assert.match(frame(), /START web/);
  await close();
  const again = (await visit()).frame();
  assert.doesNotMatch(again, /START web/);
  assert.match(again, /= #00f5ff/);
});

test("the jukebox shows at once whether it plays", async () => {
  const { scene, visit } = openHarbour();
  const { update, frame } = await visit({
    jukeboxSeen: false, sceneSettings: { ...scene.defaultSceneSettings(), paused: true }
  });
  frame();
  const inviting = frame();
  await update({ jukeboxSeen: true });
  const silent = frame();
  assert.notEqual(silent, inviting);
  await update({ musicOn: true });
  assert.notEqual(frame(), silent);
});

test("reset brings back the whole picture", async () => {
  const { visit } = openHarbour();
  const { canvas, zoomIn, reset, drag } = await visit();
  for (let i = 0; i < 4; i++) await zoomIn();
  await drag(300, 200, 200, 150);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"]);
  await reset();
  assert.deepEqual([...size(canvas), ...offset(canvas)], ["640px", "360px", 640, 360, "0px", "0px"]);
});
