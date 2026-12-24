import assert from "node:assert/strict";
import test from "node:test";
import { loadWebview } from "./webview.mjs";

const { keepFocus } = loadWebview('export { keepFocus } from "./useFocusReturn";');

/** Something that others listen to. `listening` is empty once they have all stopped. */
function emitter() {
  const listening = new Map();
  return {
    listening,
    addEventListener: (type, listener) => listening.set(type, listener),
    removeEventListener: (type, listener) => listening.get(type) === listener && listening.delete(type),
    fire: (type, target) => listening.get(type)?.({ target })
  };
}

/** A page with a filter and, after it, the Stop button that has the keyboard. Events come as Chromium sends them. */
function openPage(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let elements = [];
  let changed;
  const body = {};
  class HTMLElement {
    isConnected = true;
    compareDocumentPosition(other) { return elements.indexOf(other) > elements.indexOf(this) ? 4 : 2; }
    focus() { document.activeElement = this; document.fire("focusin", this); }
  }
  const [filter, stop, mute] = elements = [new HTMLElement(), new HTMLElement(), new HTMLElement()];
  const document = Object.assign(emitter(), {
    body, activeElement: body, focused: true, hasFocus: () => document.focused,
    querySelectorAll: () => elements.filter((element) => element === filter), querySelector: () => filter
  });
  const window = emitter();
  class MutationObserver {
    constructor(callback) { changed = callback; }
    observe() {}
    disconnect() { changed = undefined; }
  }
  Object.assign(globalThis, { document, window, HTMLElement, MutationObserver, Node: { DOCUMENT_POSITION_FOLLOWING: 4 } });
  const end = keepFocus();
  stop.focus();
  return {
    document, window, end, changed: () => changed,
    where: () => [[body, "nothing"], [filter, "filter"], [stop, "stop"], [mute, "mute"]].find(([it]) => it === document.activeElement)[1],
    /** The event first, then the browser moves the focus: to a control, away, or nowhere, as on a scrollbar. */
    press(on) {
      document.fire("mousedown");
      if (on === "scene") document.activeElement = body;
      else if (on !== "scrollbar") ({ stop, mute })[on].focus();
      t.mock.timers.tick(0);
    },
    release() { for (const type of ["pointerup", "mouseup", "click"]) document.fire(type); t.mock.timers.tick(0); },
    /** A scan draws the page without Stop. */
    remove() {
      elements = elements.filter((element) => element !== stop);
      stop.isConnected = false;
      if (document.activeElement === stop) document.activeElement = body;
      changed?.();
    },
    /** VS Code asks something and takes the keyboard. */
    leave() { document.activeElement = body; document.focused = false; },
    comeBack() { document.focused = true; window.fire("focus"); }
  };
}

for (const [what, steps, expected] of [
  ["a control that vanishes hands over to the nearest anchor before it", (page) => page.remove(), "filter"],
  ["a click on the scene gives the keyboard up", (page) => { page.press("scene"); page.release(); page.remove(); }, "nothing"],
  ["a drag on the scene gives it up before its end", (page) => { page.press("scene"); page.remove(); page.release(); }, "nothing"],
  ["a click on the scrollbar gives nothing up", (page) => { page.press("scrollbar"); page.release(); page.remove(); }, "filter"],
  ["a question gives it back to who had it", (page) => { page.leave(); page.comeBack(); }, "stop"],
  ["a question that opens during the second press of a double click does too", (page) => {
    page.document.fire("mousedown");
    page.leave();
    page.release();
    page.comeBack();
  }, "stop"],
  ["what vanishes during a question is made up for after it", (page) => {
    page.leave();
    page.remove();
    assert.equal(page.where(), "nothing", "the question keeps the keyboard");
    page.comeBack();
  }, "filter"],
  ["another control that was clicked keeps it", (page) => { page.press("mute"); page.release(); page.remove(); }, "mute"]
]) {
  test(what, (t) => {
    const page = openPage(t);
    steps(page);
    assert.equal(page.where(), expected);
    page.end();
    assert.deepEqual([page.document.listening.size, page.window.listening.size, page.changed()], [0, 0, undefined], "nothing stays behind");
  });
}
