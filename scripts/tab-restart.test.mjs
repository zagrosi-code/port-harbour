// The harbour's tab in the editor after VS Code has restarted its extensions, and after a reload of the window.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import { listener, makeView, openHost } from "./extension-host.mjs";
import { group } from "./tab-host.mjs";

const HARBOUR = "Port Harbour";
/** VS Code puts a word of its own in front of the kind. */
const kinds = { [HARBOUR]: "mainThreadWebview-harbour.panel", Preview: "mainThreadWebview-markdown.preview" };

/** Opens the extension in a window that has these tabs already. */
const restart = (groups, options) => openHost({ tabs: { groups, kinds, ...options?.tabs }, ...options?.host });

/** Where each panel of the extension was opened, and whether it left the keyboard where that was. */
const opened = ({ panels }) => panels.map(({ args: [, , { viewColumn, preserveFocus }] }) => [viewColumn, preserveFocus]);

test("a harbour in front gets a new page at its place, and nobody loses the keyboard to it", () => {
  const host = restart([group(["readme.txt"], "readme.txt"), group(["notes.txt", HARBOUR], HARBOUR, false)]);
  assert.deepEqual(opened(host), [[2, true]]);
  assert.deepEqual(host.row.closed, [[HARBOUR, 2, true]], "the page that nobody answers is gone");
  assert.equal(host.children.length, 1, "it is alive");
  host.publish(listener());
  assert.equal(host.panels[0].messages.at(-1).type, "snapshot");
});

test("one behind another tab waits until somebody looks at it, and then takes the keyboard like any tab", () => {
  for (const isWorkedIn of [true, false]) {
    const host = restart([group(["readme.txt", HARBOUR], "readme.txt", isWorkedIn)]);
    host.row.arrange(group(["readme.txt", HARBOUR, "notes.txt"], "notes.txt", isWorkedIn));
    assert.deepEqual([opened(host), host.row.closed, host.children.length], [[], [], 0], "nobody has looked");
    host.row.arrange(group(["readme.txt", HARBOUR], HARBOUR, isWorkedIn));
    assert.deepEqual(opened(host), [[1, !isWorkedIn]]);
    assert.deepEqual(host.row.closed, [[HARBOUR, 1, true]]);
    assert.equal(host.children.length, 1);
  }
});

test("a pinned harbour stays pinned where the user works, and nothing else is pinned", () => {
  const labels = ["readme.txt", HARBOUR];
  for (const [isWorkedIn, pinned, commands] of [
    [true, [HARBOUR], [["workbench.action.pinEditor"]]], [true, ["readme.txt"], []], [false, [HARBOUR], []]
  ]) {
    const inFront = group(labels, HARBOUR, isWorkedIn, pinned);
    assert.deepEqual(restart([inFront]).executed, commands);
    const host = restart([group(labels, "readme.txt", isWorkedIn, pinned)]);
    assert.deepEqual(host.executed, [], "nobody has looked");
    host.row.arrange(inFront);
    assert.deepEqual([host.executed, host.panels.length], [commands, 1]);
  }
});

test("a harbour that lives is left alone, however its tab is moved", () => {
  const host = restart([]);
  host.command("harbour.show");
  host.row.arrange(group([HARBOUR], HARBOUR));
  host.row.arrange(group(["readme.txt"], "readme.txt", false), group([HARBOUR], HARBOUR));
  assert.equal(host.panels.length, 1);
  assert.deepEqual(host.row.closed, []);
});

test("opening the harbour again takes away the tab that was left, and closing it does too", () => {
  const behind = [group(["readme.txt", HARBOUR], "readme.txt")];
  const host = restart(behind);
  host.command("harbour.show");
  assert.equal(host.panels.length, 1);
  assert.deepEqual(host.row.closed, [[HARBOUR, 1, true]]);

  const closed = restart(behind);
  closed.command("harbour.close");
  assert.deepEqual(closed.row.closed, [[HARBOUR, 1, true]]);
  // VS Code tells of the tabs before it has closed it.
  closed.row.arrange(group(["readme.txt", HARBOUR], HARBOUR));
  assert.deepEqual([closed.panels.length, closed.children.length], [0, 0], "closed stays closed");
});

test("nothing opens where no tab was left, and nobody else's is touched", () => {
  const others = ["readme.txt", "Preview", "harbour.panel"];
  for (const groups of [[], [group(others, "readme.txt")], [group(others, "Preview")], [group(others, "harbour.panel")]]) {
    const host = restart(groups);
    host.row.arrange(...groups);
    host.command("harbour.close");
    assert.deepEqual([opened(host), host.row.closed, host.children.length], [[], [], 0]);
  }
  const namesake = restart([group([HARBOUR], HARBOUR)], { tabs: { kinds: { [HARBOUR]: "mainThreadWebview-other-harbour.panel" } } });
  assert.deepEqual([opened(namesake), namesake.row.closed], [[], []], "the page of another extension");
});

test("a tab that VS Code does not close is logged", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const host = restart([group([HARBOUR], HARBOUR)], { tabs: { close: () => { throw new Error("not now"); } } });
  await new Promise(setImmediate);
  assert.equal(host.panels.length, 1);
  assert.deepEqual(log.mock.calls.map(({ arguments: [text, err] }) => [text, err.message]), [["[harbour] failed to close an old tab", "not now"]]);
});

test("a harbour that was closed stays closed until somebody opens it, also in a view that VS Code brings back", () => {
  const kept = {};
  /** VS Code itself opens the view in the Activity Bar again, if that was in sight. The page asks at once how it is. */
  const open = (groups = []) => {
    const host = restart(groups, { host: { kept } });
    const view = makeView();
    host.sidebar.provider.resolveWebviewView(view);
    view.webview.send({ type: "syncControls" });
    return { host, view, isClosed: () => view.messages.findLast(({ type }) => type === "controls").closed };
  };
  const first = open();
  assert.deepEqual([first.isClosed(), first.host.children.length], [false, 1]);
  first.host.command("harbour.close");
  first.host.deactivate();

  const restarted = open([group([HARBOUR], HARBOUR)]);
  assert.deepEqual([restarted.isClosed(), restarted.host.children.length, restarted.host.panels.length], [true, 0, 0]);
  assert.deepEqual(restarted.host.row.closed, [[HARBOUR, 1, true]]);
  restarted.host.deactivate();

  const reloaded = open();
  assert.deepEqual([reloaded.isClosed(), reloaded.host.children.length], [true, 0]);
  reloaded.view.webview.send({ type: "reopen" });
  assert.deepEqual([reloaded.isClosed(), reloaded.host.children.length], [false, 1]);
  reloaded.host.deactivate();

  const last = open();
  assert.deepEqual([last.isClosed(), last.host.children.length], [false, 1], "an open one stays open");
});

const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL("../webview-ui/src/vscode.ts", import.meta.url))], bundle: true, write: false, format: "cjs"
});

/** Loads the page into a tab. `session` belongs to the window, and `state` is what VS Code keeps for this one tab. */
function openTab(session, state) {
  const module = { exports: {} };
  const tab = { get state() { return state; }, load: (key, fallback) => module.exports.loadPersistedState(key, fallback), save: (key, value) => module.exports.savePersistedState(key, value) };
  const window = { acquireVsCodeApi: () => ({ getState: () => state, setState: (next) => { state = next; } }) };
  compileFunction(outputFiles[0].text, ["module", "window", "sessionStorage"])(module, window, session);
  return tab;
}

const makeSession = () => {
  const kept = new Map();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); } };
};

test("the new page looks like the one before it", () => {
  const session = makeSession();
  const before = openTab(session);
  assert.equal(before.load("hasSeenTutorial", false), false);
  before.save("hasSeenTutorial", true);
  before.save("scene", { theme: "tokyo" });

  const after = openTab(session);
  assert.equal(after.load("hasSeenTutorial", false), true, "the help does not come again");
  assert.deepEqual(after.load("scene", null), { theme: "tokyo" });
  after.save("sidebarOpen", true);
  assert.deepEqual(after.state, { hasSeenTutorial: true, scene: { theme: "tokyo" }, sidebarOpen: true });

  const other = openTab(session, { scene: { theme: "ocean" } });
  assert.deepEqual([other.load("scene", null), other.load("sidebarOpen", false)], [{ theme: "ocean" }, false], "what VS Code keeps counts");
});

test("a page without a session keeps what VS Code keeps", () => {
  const refused = () => { throw new Error("SecurityError"); };
  for (const session of [{ getItem: refused, setItem: refused }, { getItem: () => "{", setItem: refused }, { getItem: () => "7", setItem: refused }]) {
    const tab = openTab(session);
    assert.equal(tab.load("audio", "none"), "none");
    tab.save("audio", "loud");
    tab.save("scene", "night");
    assert.deepEqual(tab.state, { audio: "loud", scene: "night" });
  }
});
