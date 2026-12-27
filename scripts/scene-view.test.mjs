import test from "node:test";
import assert from "node:assert/strict";
import { held, missing } from "./berths.mjs";
import { isLit, sail, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";

const offset = (canvas) => [canvas.style.left, canvas.style.top];
const size = (canvas) => [canvas.style.width, canvas.style.height, canvas.width, canvas.height];

/** The ports whose whole plate is on a page of this size. Nothing may drift, so that everybody lies where `sail` says. */
function platesInView(scene, canvas, [width, height], conns, expected = []) {
  const scale = canvas.clientWidth / canvas.width;
  const [left, top] = offset(canvas).map(parseFloat);
  return sail(scene, conns, { expected }).hits.filter(({ signs: [{ x, y, w, h }] }) => x * scale + left >= 0 && (x + w) * scale + left <= width
    && (y - scene.SKY_TOP) * scale + top >= 0 && (y + h - scene.SKY_TOP) * scale + top <= height).map(({ port }) => port);
}

/** A harbour in which nothing moves by itself, on a page of 640 by 360 */
async function openPaused(props) {
  const harbour = openHarbour();
  return { ...harbour, ...await harbour.visit({ sceneSettings: { ...harbour.scene.defaultSceneSettings(), paused: true }, ...props }) };
}

test("the picture fills its window and is drawn for the display it is on", async () => {
  const { window, visit } = openHarbour();
  const { canvas, resize } = await visit();
  assert.deepEqual(size(canvas), ["640px", "360px", 640, 360]);
  window.devicePixelRatio = 2;
  resize(500, 180);
  assert.deepEqual(size(canvas), ["500px", "180px", 500, 180], "a low window has less sky, and vessels as large as any other");
  resize(1280, 720);
  assert.deepEqual(size(canvas), ["1280px", "720px", 640, 360]);
  window.devicePixelRatio = 3;
  resize(500, 270);
  assert.deepEqual(size(canvas), ["500px", "270px", 500, 270]);
});

test("zoom goes in whole steps, one back and four closer", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, zoomIn, zoomOut } = await visit();
  resize(1280, 720);
  assert.deepEqual(size(canvas), ["1280px", "720px", 640, 360]);
  await zoomIn();
  assert.deepEqual(size(canvas), ["1920px", "1080px", 640, 360]);
  for (let i = 0; i < 9; i++) await zoomIn();
  assert.deepEqual(size(canvas), ["3840px", "2160px", 640, 360]);
  for (let i = 0; i < 12; i++) await zoomOut();
  assert.deepEqual(size(canvas), ["1280px", "720px", 1280, 720], "whoever steps back sees more of the harbour");
});

test("dragging moves an enlarged picture as far as its edges", async () => {
  const { visit } = openHarbour();
  const { canvas, zoomIn, press, move, release, drag } = await visit();
  await zoomIn();
  await drag(0, 0, 9000, 9000);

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

test("a picture that fits stays where it is", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, drag } = await visit();
  resize(1000, 360);
  assert.deepEqual(size(canvas), ["1000px", "360px", 1000, 360]);
  await drag(300, 200, 200, 100);
  assert.deepEqual(offset(canvas), ["0px", "0px"]);
});

test("zooming out keeps the picture in view", async () => {
  const { scene, visit } = openHarbour();
  const { canvas, resize, zoomIn, zoomOut, drag } = await visit();
  for (let i = 0; i < 3; i++) await zoomIn();
  await drag(9000, 9000, 0, 0);
  assert.deepEqual(offset(canvas), ["-1920px", "-1080px"]);
  for (const expected of [["-1280px", "-720px"], ["-640px", "-360px"], ["0px", "0px"]]) {
    await zoomOut();
    assert.deepEqual(offset(canvas), expected);
  }
  await zoomIn();
  await drag(9000, 9000, 0, 0);
  /** Which columns and rows of the harbour are in view */
  const inView = (...page) => {
    const [scale, ...from] = [canvas.clientWidth / canvas.width, ...offset(canvas).map(parseFloat)];
    return page.flatMap((side, i) => [0, side].map((end) => (end - from[i]) / scale + (i ? scene.SKY_TOP : 0)));
  };
  const [left, right, top, bottom] = inView(640, 360);
  resize(1000, 500);
  const [from, to, high, low] = inView(1000, 500);
  assert.ok(from <= left && to >= right && high <= top && low >= bottom, "a larger page shows more of the same picture");
});

test("a closer look keeps vessels in view, however few there are and wherever they lie", async () => {
  for (const ratio of [1, 2]) for (const count of [1, 2, 4, 8, 24, 60]) {
    const { scene, window, visit } = openHarbour();
    window.devicePixelRatio = ratio;
    const conns = town(count);
    const { canvas, resize, frame, zoomIn, reset, close } = await visit({
      snapshot: { conns }, sceneSettings: { ...scene.defaultSceneSettings(), paused: true }
    });
    for (const page of [[640, 360], [1280, 720], [300, 900], [170, 868], [1000, 300], [1920, 1000]]) {
      resize(...page);
      await reset();
      for (let step = 1; step <= 4; step++) {
        await zoomIn();
        frame();
        assert.ok(platesInView(scene, canvas, page, conns).length, `none of ${count} plates after ${step} steps in ${page}, ${ratio} pixels each`);
      }
    }
    await close();
    scene.setHarbourSize(640, 360);
  }
});

test("the closest look has room for a whole vessel and its word, in a low window too", async () => {
  const conns = [listener(3000, "node")];
  const expected = [held("taken", conns[0])];
  const { scene, canvas, resize, frame, zoomIn } = await openPaused({ snapshot: { conns }, expected });
  for (const page of [[620, 150], [300, 150], [1000, 200], [640, 360]]) {
    resize(...page);
    for (let step = 1; step <= 4; step++) await zoomIn();
    frame();
    assert.deepEqual(platesInView(scene, canvas, page, conns, expected), [3000], `${page}`);
  }
  scene.setHarbourSize(640, 360);
});

test("a closer look goes on to whoever is there, once the berth that it went to has gone", async () => {
  const server = (port, pid) => listener(port, "node", { pid });
  const wanted = [missing(3000, "Web app")];
  for (const [what, before, after, expected = []] of [
    ["a server that has started again", [server(3000, 1)], [server(3000, 2)]],
    ["the first server after an empty harbour", [], [server(3000, 1)]],
    ["the server of an empty berth", [], [server(3000, 1)], wanted],
    ["another server", [server(5000, 1), server(3000, 1)], [server(3000, 1)]]
  ]) {
    const { scene, canvas, update, frame, zoomIn, zoomOut } = await openPaused({ snapshot: { conns: before }, expected });
    if (before.length > 1) await update({ selectedKey: scene.connKey(before[0]) });
    frame();
    await zoomIn();
    frame();
    await update({ snapshot: { conns: after } });
    frame();
    await zoomOut();
    await zoomIn();
    frame();
    assert.deepEqual(platesInView(scene, canvas, [640, 360], after, expected), [3000], what);
  }
});

test("a closer look stays where somebody has put the picture, and the closest one leaves it there", async () => {
  const { canvas, frame, resize, drag, zoomIn, reset } = await openPaused({ snapshot: { conns: town(3) } });
  const page = [640, 360];
  /** The place in the scene that is in the middle of the page */
  const middle = () => offset(canvas).map((side, i) => (page[i] / 2 - parseFloat(side)) * canvas.width / canvas.clientWidth);
  resize(...page);
  for (const [right, down] of [[200, 0], [-150, 0], [0, 150], [90, 40]]) {
    await reset();
    await zoomIn();
    frame();
    await drag(0, 0, right, down);
    const before = middle();
    for (let step = 2; step <= 4; step++) {
      await zoomIn();
      frame();
      assert.ok(middle().every((place, i) => Math.abs(place - before[i]) < 1), `from ${before} to ${middle()} with step ${step}`);
    }
    await drag(0, 0, 60, 60);
    const moved = offset(canvas);
    await zoomIn();
    frame();
    assert.deepEqual(offset(canvas), moved, "no step is left");
  }
});

test("a closer look goes to the vessel that was chosen in the harbour", async () => {
  const { scene, visit } = openHarbour();
  const conns = town(24);
  const paused = { ...scene.defaultSceneSettings(), paused: true };
  let chosen;
  const { canvas, frame, click, update, zoomIn, reset } = await visit({ snapshot: { conns }, sceneSettings: paused, onSelect: (key) => { chosen = key; } });
  frame();
  for (const { key, home, signs: [{ x, y }] } of sail(scene, conns).hits.filter((_, i) => i % 7 === 0)) {
    await click(x + 3, y + 3);
    assert.equal(chosen, key);
    await update({ selectedKey: key });
    for (let step = 1; step <= 4; step++) {
      await zoomIn();
      frame();
      const scale = canvas.clientWidth / canvas.width;
      const at = [home.x, home.y].map((side, i) => side * scale + parseFloat(offset(canvas)[i]));
      assert.ok(at[0] > 0 && at[0] < 640 && at[1] > 0 && at[1] < 360, `${key} at ${at} after ${step} steps`);
    }
    await reset();
  }
});

test("a vessel that a closer look went to stays in view when the window changes", async () => {
  const { scene, visit } = openHarbour();
  const conns = town(1);
  const { canvas, resize, frame, zoomIn } = await visit({ snapshot: { conns }, sceneSettings: { ...scene.defaultSceneSettings(), paused: true } });
  resize(1280, 720);
  frame();
  await zoomIn();
  for (const page of [[1280, 500], [400, 900], [1900, 900], [300, 600]]) {
    resize(...page);
    frame();
    const { home } = sail(scene, conns).hits[0];
    const scale = canvas.clientWidth / canvas.width;
    const at = [home.x, home.y - scene.SKY_TOP].map((side, i) => side * scale + parseFloat(offset(canvas)[i]));
    assert.ok(at.every((side, i) => side > 0 && side < page[i]), `at ${at} in ${page}`);
  }
});

test("a harbour that the sidebar has covered comes back as it was", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, zoomIn, drag } = await visit();
  resize(328, 700);
  await zoomIn();
  await zoomIn();
  await drag(0, 0, 100, 300);
  const before = [...size(canvas), ...offset(canvas)];
  for (const width of [240, 40, 0, 40, 120, 240, 328]) resize(width, 700);
  assert.deepEqual([...size(canvas), ...offset(canvas)], before);
});

test("no step of the zoom is lost when the window has changed since the one before", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, zoomIn, zoomOut } = await visit();
  resize(1280, 720);
  await zoomOut();
  resize(1280, 400);
  const before = size(canvas);
  await zoomIn();
  assert.notDeepEqual(size(canvas), before);
});

test("a harbour opens in a browser that cannot count the pixels of the screen", async () => {
  const { visit } = openHarbour({ isSafari: true });
  const { canvas, resize, frame } = await visit();
  assert.notEqual(frame(), "");
  resize(800, 400);
  assert.deepEqual(size(canvas), ["800px", "400px", 800, 400]);
});

test("in an empty harbour the middle of the lower edge holds still with each step of the zoom", async () => {
  const { visit } = openHarbour();
  const { canvas, zoomIn, zoomOut } = await visit();
  for (let scale = 2; scale <= 5; scale++) {
    await zoomIn();
    assert.deepEqual(offset(canvas), [`${320 - 320 * scale}px`, `${360 - 360 * scale}px`]);
  }
  await zoomOut();
  assert.deepEqual(offset(canvas), ["-960px", "-1080px"]);
});

test("a button released elsewhere ends the drag", async () => {
  const { visit } = openHarbour();
  const selected = [];
  const { canvas, zoomIn, press, move, releaseElsewhere, click, drag } = await visit({ onSelect: (key) => selected.push(key) });
  await zoomIn();
  await drag(0, 0, 9000, 9000);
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
  const conns = [listener(3000, "node"), listener(3001, "node"), listener(5432, "postgres")];
  const { of } = sail(openHarbour().scene, conns);
  const { update, frame, click } = await visit({
    snapshot: { conns },
    onSelect: (key) => log.push(key),
    onToggleJukebox: () => log.push("jukebox")
  });
  const clicked = async (x, y) => {
    log.length = 0;
    await click(x, y);
    return log.slice();
  };
  /** Whether the light gets to its vessel, and whether it puts all else in the shade */
  const lightOn = (conn) => {
    for (let i = 0; i < 120; i++) frame();
    const picture = frame();
    return [isLit(picture, of(conn).home), /rgba\(5,9,22,0\.[1-9]/.test(picture)];
  };
  frame();

  // Three vessels, the first beside the lighthouse.
  assert.deepEqual(await clicked(105, 262), ["prime", connKey(conns[0]), "horn 0.5"]);
  await update({ selectedKey: connKey(conns[0]) });
  assert.deepEqual(lightOn(conns[0]), [true, true], "a chosen vessel stands in the light");

  assert.deepEqual(await clicked(...find("princess")), ["prime"]);
  assert.deepEqual(await clicked(...find("jukebox")), ["prime", "jukebox"]);
  assert.deepEqual(lightOn(conns[0]), [true, true], "neither of them changes the selection");

  // Past the harbour master, who has the princess's flowers to buy.
  assert.deepEqual(await clicked(230, 200), ["prime", "TCP:127.0.0.1:5432->*:*#5432"]);
  await update({ selectedKey: connKey(conns[2]) });
  assert.deepEqual(lightOn(conns[2]), [true, false], "a building leaves the town beside its vessel as it is");
  assert.deepEqual(await clicked(20, 20), ["prime", null]);
});

test("the back row peeks over the roofs and cannot be chosen", async () => {
  const { scene, visit } = openHarbour();
  const peeks = (all) => {
    const front = all.find((b) => !b.back);
    return all.find((b) => b.back && b.topY < front.topY && b.x + 10 >= front.x && b.x + 10 < front.x + front.width);
  };
  const name = Array.from({ length: 500 }, (_, i) => `nginx-${i}`).find((name) => peeks(scene.buildSkyline([listener(80, name)], "mediterranean")));
  const conns = [listener(80, name)];
  const selected = [];
  const { frame, click } = await visit({ snapshot: { conns }, onSelect: (key) => selected.push(key) });
  frame();
  const skyline = scene.buildSkyline(conns, "mediterranean");
  const front = skyline.find((b) => !b.back);
  const behind = peeks(skyline);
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
  await move(105, 262);
  frame();
  assert.deepEqual(await discoveries(), [], "a vessel is not a discovery");
  await move(...lighthouse);
  await leave();
  frame();
  assert.deepEqual(await discoveries(), [], "the pointer left before the next frame");

  resize(640, 720);
  await zoomIn();
  const scale = canvas.clientWidth / canvas.width;
  assert.equal(scale, 3);
  await move(...lighthouse.map((n, i) => n * scale + parseFloat(offset(canvas)[i])));
  frame();
  frame();
  assert.deepEqual(await discoveries(), ["lighthouse"]);
});

test("pointing and clicking follow a moved picture", async () => {
  const { scene, visit, find } = openHarbour();
  const selected = [];
  const conn = listener(3000, "node");
  const { canvas, zoomIn, drag, move, click, frame, discoveries } = await visit({
    snapshot: { conns: [conn] }, onSelect: (key) => selected.push(key)
  });
  await zoomIn();
  await drag(300, 200, 260, 0);
  frame();
  const shown = (...place) => place.map((n, i) => n * 2 + parseFloat(offset(canvas)[i]));
  await click(...shown(105, 262));
  assert.deepEqual(selected, [scene.connKey(conn)]);
  await move(...shown(...find("lighthouse")));
  frame();
  assert.deepEqual(await discoveries(), ["lighthouse"]);
});

test("a mouse that has left points at nothing, wherever the picture grows", async () => {
  const { visit, find } = openHarbour();
  const { resize, update, move, leave, frame, discoveries } = await visit();
  frame();
  const place = find("lighthouse").map((n) => n * 2);
  await move(...place);
  frame();
  assert.deepEqual(await discoveries(), [], "the water beside the lighthouse");
  await leave();
  resize(1280, 720);
  await update({});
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
  frame(1000);
  await update({ snapshot: { conns: [] } });
  const later = frame(1500);
  assert.equal(later.match(/= #4b91ad/g).length, 1, "one ship brings the container");
});

test("a Docker notice goes with the view that showed it, while its ship sails on", async () => {
  const { visit } = openHarbour();
  const { update, frame, close } = await visit();
  await update({ recentEvents: [{ action: "start", name: "web", id: "c1" }] });
  assert.match(frame(), /= #4b91ad/);
  await close();
  const again = (await visit()).frame();
  assert.match(again, /= #4b91ad/);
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
  await zoomIn();
  await drag(0, 0, 9000, 9000);
  await drag(300, 200, 200, 150);
  assert.deepEqual(offset(canvas), ["-100px", "-50px"]);
  await reset();
  assert.deepEqual([...size(canvas), ...offset(canvas)], ["640px", "360px", 640, 360, "0px", "0px"]);
});

test("no step, drag or change of size ever shows anything beside the picture", async () => {
  const { visit } = openHarbour();
  const { canvas, resize, zoomIn, zoomOut, drag, reset } = await visit();
  let seed = 7;
  const any = (below) => (seed = (seed * 48271) % 2147483647) % below;
  let page = [640, 360];
  for (let i = 0; i < 400; i++) {
    const act = any(6);
    if (act === 0) { page = [170 + any(1500), 60 + any(1200)]; resize(...page); await zoomIn(); await zoomOut(); }
    if (act === 1) await zoomIn();
    if (act === 2) await zoomOut();
    if (act === 3 || act === 4) await drag(any(page[0]), any(page[1]), any(3 * page[0]) - page[0], any(3 * page[1]) - page[1]);
    if (act === 5 && !any(5)) await reset();
    const [left, top] = offset(canvas).map(parseFloat), what = `${i}: ${page} ${left},${top} ${canvas.clientWidth}x${canvas.clientHeight}`;
    assert.ok(left <= 0 && top <= 0 && left + canvas.clientWidth >= page[0] && top + canvas.clientHeight >= page[1], what);
    assert.equal(canvas.clientWidth % canvas.width, 0, `${what} is a whole multiple`);
  }
});
