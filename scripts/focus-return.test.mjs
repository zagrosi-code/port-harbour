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

/**
 * A page where the Stop button has the keyboard. All other controls are anchors: two before it and one after. Events
 * come as Chromium sends them.
 */
function openPage(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let changed;
  const body = { name: "nothing", isConnected: true };
  /** Who got the keyboard from a script, and how. */
  const given = [];
  class HTMLElement {
    isConnected = true;
    constructor(name) { this.name = name; }
    compareDocumentPosition(other) { return elements.indexOf(other) > elements.indexOf(this) ? 4 : 2; }
    /** None of them lies in another one. */
    closest() { return null; }
    focus(options) {
      given.push([this.name, options]);
      document.activeElement = this;
      document.fire("focusin", this);
    }
  }
  let elements = ["tabs", "filter", "stop", "mute"].map((name) => new HTMLElement(name));
  const named = (wanted) => elements.find(({ name }) => name === wanted);
  const anchors = () => elements.filter(({ name }) => name !== "stop");
  const document = Object.assign(emitter(), {
    body, activeElement: body, focused: true, hasFocus: () => document.focused,
    querySelectorAll: anchors, querySelector: () => anchors()[0] ?? null
  });
  const window = emitter();
  class MutationObserver {
    constructor(callback) { changed = callback; }
    observe() {}
    disconnect() { changed = undefined; }
  }
  Object.assign(globalThis, { document, window, HTMLElement, MutationObserver, Node: { DOCUMENT_POSITION_FOLLOWING: 4 } });
  const end = keepFocus();
  named("stop").focus();
  given.length = 0;
  return {
    given,
    where: () => document.activeElement.name,
    /**
     * The event first, then the browser moves the focus: to a control, away, or nowhere, as on a scrollbar. A scan can
     * draw the page right then.
     */
    press(on) {
      document.fire("mousedown");
      if (on === "scene") document.activeElement = body;
      else named(on)?.focus();
      changed();
      t.mock.timers.tick(0);
    },
    release() {
      for (const type of ["pointerup", "mouseup", "click"]) document.fire(type);
      t.mock.timers.tick(0);
    },
    /** A scan draws the page without these. */
    remove(...names) {
      for (const name of names) named(name).isConnected = false;
      elements = elements.filter(({ isConnected }) => isConnected);
      if (!document.activeElement.isConnected) document.activeElement = body;
      changed?.();
    },
    /** VS Code asks something and takes the keyboard. */
    leave() { document.activeElement = body; document.focused = false; },
    comeBack() { document.focused = true; window.fire("focus"); },
    /** During the second press of a double click, whose first one asked. */
    leaveAtPress() {
      document.fire("mousedown");
      this.leave();
      t.mock.timers.tick(0);
    },
    end() {
      end();
      assert.deepEqual([document.listening.size, window.listening.size, changed], [0, 0, undefined], "nothing stays behind");
    }
  };
}

for (const [what, steps, expected] of [
  ["a control that vanishes hands over to the nearest anchor before it", (page) => page.remove("stop"), "filter"],
  ["one that vanishes with all before it hands over to the first of the page", (page) => page.remove("tabs", "filter", "stop"), "mute"],
  ["a change elsewhere moves nothing", (page) => page.remove("filter"), "stop"],
  ["a click on the scene gives the keyboard up", (page) => { page.press("scene"); page.release(); page.remove("stop"); }, "nothing"],
  ["a drag on the scene gives it up before its end", (page) => { page.press("scene"); page.remove("stop"); page.release(); }, "nothing"],
  ["a click on the scrollbar gives nothing up", (page) => { page.press("scrollbar"); page.release(); page.remove("stop"); }, "filter"],
  ["another control that was clicked keeps it", (page) => { page.press("mute"); page.release(); page.remove("stop"); }, "mute"],
  ["a question gives it back to who had it", (page) => { page.leave(); page.comeBack(); }, "stop"],
  ["a question that opens during a press does too", (page) => { page.leaveAtPress(); page.release(); page.comeBack(); }, "stop"],
  ["what vanishes during a question is made up for after it", (page) => {
    page.leave();
    page.remove("stop");
    assert.equal(page.where(), "nothing", "the question keeps the keyboard");
    page.comeBack();
  }, "filter"],
  ["what was given up stays so after a question", (page) => { page.press("scene"); page.leave(); page.comeBack(); }, "nothing"]
]) {
  test(what, (t) => {
    const page = openPage(t);
    steps(page);
    assert.equal(page.where(), expected);
    page.end();
  });
}

test("a page that gets the keyboard back stays as it was scrolled, and what takes over from a control comes into view", (t) => {
  const page = openPage(t);
  page.comeBack();
  assert.deepEqual(page.given, [], "nothing was lost");
  page.leave();
  page.comeBack();
  page.remove("stop");
  assert.deepEqual(page.given, [["stop", { preventScroll: true }], ["filter", undefined]]);
  page.end();
});
