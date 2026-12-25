// What has the keyboard is in view, and the keyboard moves the view.
import assert from "node:assert/strict";
import test from "node:test";
import { town } from "./scene-fleet.mjs";
import { listener } from "./scene-harness.mjs";
import { TS, open, withDocker } from "./scene-keyboard.mjs";

/** Where the option that has the keyboard is on the page, which is 640 by 360. */
function onPage({ document, canvas }) {
  const { left, top, width, height } = document.activeElement.style;
  const [w, h] = [canvas.clientWidth, canvas.clientHeight].map((side) => side / 100);
  const [x, y] = [parseFloat(canvas.style.left) + parseFloat(left) * w, parseFloat(canvas.style.top) + parseFloat(top) * h];
  return { left: x, top: y, right: x + parseFloat(width) * w, bottom: y + parseFloat(height) * h };
}

test("whatever has the keyboard is in view, at every size", async () => {
  const harbour = await open(town(40), withDocker);
  const { enter, key, options, draw, canvas, here } = harbour;
  await enter();
  for (const [press, width] of [["-", 480], ["=", 640], ["+", 800], ["+", 960], ["+", 1120], ["+", 1280]]) {
    assert.equal(await key(press, { shiftKey: press === "+" }), true);
    assert.equal(canvas.clientWidth, width);
    if (width % 640 && width !== 480) continue;
    await key("Home");
    const { length } = options();
    for (let i = 0; i < length; i++) {
      await draw();
      const { left, top, right, bottom } = onPage(harbour);
      assert.ok(left >= 0 && top >= 0 && right <= 640 && bottom <= 360, `${here()} at ${left},${top} with a width of ${width}`);
      await key("ArrowRight");
    }
  }
  await key("0");
  await draw();
  assert.deepEqual([canvas.clientWidth, canvas.style.left, canvas.style.top], [640, "0px", "0px"]);
});

test("Shift and the arrows move the view, until the next vessel is reached", async () => {
  const harbour = await open(town(40));
  const { enter, key, canvas, here, draw } = harbour;
  await enter();
  for (let i = 0; i < 4; i++) await key("+");
  await draw();
  const before = here();
  const offset = () => [canvas.style.left, canvas.style.top].map(parseFloat);
  const [left, top] = offset();
  await key("ArrowRight", { shiftKey: true });
  await key("ArrowUp", { shiftKey: true });
  await draw();
  assert.deepEqual(offset(), [left - 80, Math.min(0, top + 45)], "an eighth of what is in view");
  assert.equal(here(), before);
  for (let i = 0; i < 9; i++) await key("ArrowRight", { shiftKey: true });
  await draw();
  assert.deepEqual(offset()[0], -640, "as far as the edge");
  const isInView = () => {
    const { left, right } = onPage(harbour);
    return left >= 0 && right <= 640;
  };
  assert.ok(!isInView());
  await key("ArrowRight");
  await draw();
  assert.ok(isInView());

  // A key that leads no further, or chooses, brings the view back as well.
  for (const back of ["ArrowLeft", "Enter"]) {
    await key("Home");
    for (let i = 0; i < 9; i++) await key("ArrowRight", { shiftKey: true });
    await draw();
    assert.ok(!isInView());
    await key(back);
    await draw();
    assert.ok(isInView(), back);
  }
});

test("a press on the picture that brings the page back finds it where it was", async () => {
  const harbour = await open(town(40));
  const { enter, key, canvas, draw, document, leavePage, returnToPage } = harbour;
  const offset = () => [canvas.style.left, canvas.style.top];
  await enter();
  for (let i = 0; i < 4; i++) await key("+");
  for (let i = 0; i < 9; i++) await key("ArrowRight", { shiftKey: true });
  await draw();
  const [element, before] = [document.activeElement, offset()];
  const comeBack = async (pressed) => {
    leavePage();
    await draw();
    returnToPage();
    element.focus();
    // The browser gives the focus back, and takes it away again before the next frame.
    if (pressed) document.body.focus();
    await draw(2);
  };
  await comeBack(true);
  assert.deepEqual(offset(), before);
  await comeBack(false);
  assert.notDeepEqual(offset(), before, "without a press, what has the keyboard comes into view");
});

test("a view that moves while a scan still settles leaves one harbour behind, and that is the new one", async () => {
  const conns = town(40);
  const { clock, enter, key, draw, update, frame } = await open(conns);
  await enter();
  for (let i = 0; i < 4; i++) await key("+");
  for (let i = 0; i < 9; i++) await key("ArrowRight", { shiftKey: true });
  await draw();
  await key("Home");
  // On a busy computer React takes so long over a scan that a picture is due before it is done.
  let isRead = false;
  const slow = {
    ts: TS + 1000,
    get conns() {
      isRead = true;
      clock.now += 6;
      return [...conns, listener(9999, "node")];
    }
  };
  const scanned = update({ snapshot: slow });
  await new Promise(setImmediate);
  assert.ok(isRead);
  assert.match(frame(), /listen=40 /);
  await scanned;
  assert.match(await draw(), /listen=41 /);
});

test("a harbour without any room, beside a sidebar as wide as the view, offers nothing to the keyboard", async () => {
  const { enter, resize, settle, draw, here, wrapper, canvas } = await open(town(12));
  await enter();
  const before = here();
  resize(0, 360);
  await settle();
  await draw();
  assert.deepEqual(wrapper.children, [canvas]);
  resize(640, 360);
  await settle();
  await draw();
  await enter();
  assert.equal(here(), before);
});
