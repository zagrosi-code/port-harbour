// Who has the keyboard after a list that a page has opened: the page, unless something else has taken the list's place.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { until } from "./expected.mjs";
import { flush } from "./extension-host.mjs";
import { forgotten } from "./leftovers.mjs";
import { choose, openProject, script, settle } from "./starts.mjs";

const { commands, keybindings } = JSON.parse(fs.readFileSync("package.json", "utf8")).contributes;
const KEY = "harbour.isListOpen";
const LEAVE = "harbour.leaveList";

/** Whatever opens a list from the page, and the title of that list. */
const LISTS = [
  [{ type: "suggestPorts" }, "Suggest expected ports"], [{ type: "startMissing" }, "Start expected servers"],
  [{ type: "chooseStart", port: 3000 }, "Start port 3000: Web app"], [{ type: "tidyUp" }, "Tidy up leftover servers"]
];

/** A window with something for every list, where each list waits until the test answers it. */
async function open(t, options) {
  const lists = [];
  const host = await openProject(t, {
    files: { "package.json": '{"scripts":{"dev":"vite --port 3000","docs":"vite --port 3001"}}' }, tasks: (root) => [script(root, "dev", "vite")],
    uptime: 1e6, now: undefined, pick: () => new Promise((resolve) => lists.push(resolve)), ...options
  });
  host.now = Date.UTC(2026, 5, 16, 12);
  host.publish(forgotten());
  return Object.assign(host, {
    lists,
    /** Sends this from the page, and waits for the list. */
    async list(message) {
      const nth = host.picks.length;
      await host.send(message);
      await until(() => host.picks.length > nth);
      return host.picks.at(-1).options.title;
    },
    /** Answers the last list and lets the errand go on. */
    async answer(value) {
      lists.at(-1)(value);
      await settle();
    },
    hasPage: () => host.view.shown !== undefined
  });
}

test("Escape gives the page the keyboard back, whether its word comes before the list's own answer or after", async (t) => {
  for (const [message, title] of LISTS) {
    for (const when of ["before", "after"]) {
      const host = await open(t, { wait: () => { if (when === "after") host.command(LEAVE); } });
      assert.equal(await host.list(message), title);
      assert.equal(host.hasPage(), false);
      if (when === "before") host.command(LEAVE);
      await host.answer(undefined);
      assert.equal(host.hasPage(), true, `${title}, ${when}`);
    }
  }
});

test("before 1.105 VS Code keeps Escape to itself, so there the page has the keyboard back whatever has closed the list", async (t) => {
  for (const [version, isBack] of [
    ["1.85.0", true], ["1.104.3", true], ["1.105.0", false], ["1.106.0-insider", false], ["1.148.0", false], ["2.0.0", false]
  ]) {
    for (const [message, title] of LISTS) {
      const host = await open(t, { version });
      await host.list(message);
      await host.answer(undefined);
      assert.equal(host.hasPage(), isBack, `${title} in ${version}`);
    }
  }
});

test("a list that gives way to anything else leaves the keyboard to it", async (t) => {
  for (const [message, title] of LISTS) {
    const host = await open(t);
    await host.list(message);
    // VS Code closes the first list when the second one opens.
    void host.command("harbour.findPort");
    await until(() => host.picks.length === 2);
    assert.equal(host.picks[1].options.placeHolder, "Find a port, project, framework, container or process");
    host.lists[0]();
    await settle();
    assert.equal(host.hasPage(), false, title);
    assert.deepEqual([host.updates, host.desk.started, host.kills], [[], [], []], title);
  }
});

test("a list of the page that takes the place of another one gives the keyboard back, and the other does not", async (t) => {
  const host = await open(t);
  await host.list(LISTS[0][0]);
  await host.list(LISTS[3][0]);
  host.command(LEAVE);
  host.lists[0]();
  await settle();
  assert.equal(host.hasPage(), false, "the word is about the second one");
  host.lists[1]();
  await until(host.hasPage);
});

test("Enter ends a list too, with something ticked or nothing", async (t) => {
  for (const [message, title] of LISTS) {
    const host = await open(t, { confirm: () => undefined });
    await host.list(message);
    const { items } = host.picks[0];
    await host.answer(message.type === "chooseStart" ? items.find(({ starter }) => starter) : [items[0]]);
    // Of what is missing, each server asks for its starter.
    if (message.type === "startMissing") {
      assert.equal(host.hasPage(), false, "between two lists");
      await host.answer(host.picks[1].items.find(({ starter }) => starter));
    }
    assert.equal(host.hasPage(), true, title);
    if (message.type === "chooseStart") continue;
    const other = await open(t);
    await other.list(message);
    await other.answer([]);
    assert.equal(other.hasPage(), true, `${title}, nothing ticked`);
  }
});

test("no further list opens after one that gave way, and what was chosen starts all the same", async (t) => {
  const ports = { 3000: "", 3001: "", 3002: "", 3003: "" };
  const tasks = (root) => ["dev", "api", "docs"].map((name) => script(root, name, name));
  const first = await openProject(t, { ports, tasks, pick: choose("npm: docs") });
  await first.start(3003);
  for (const isCommand of [false, true]) {
    for (const [version, lists] of [["1.148.0", 3], ["1.104.3", 4]]) {
      const host = await open(t, { ports, tasks, root: first.root, kept: { ...first.kept }, version });
      if (isCommand) void host.command("harbour.startExpected");
      else await host.send({ type: "startMissing" });
      await until(() => host.picks.length === 1);
      await host.answer(host.picks[0].items);
      await host.answer(host.picks[1].items.find(({ label }) => label === "npm: dev"));
      assert.equal(host.picks[2].options.title, "Start port 3001");
      await host.answer(undefined);
      assert.equal(host.picks.length, lists, `${lists === 3 ? "none" : "one"} for port 3002`);
      if (lists === 4) await host.answer(undefined);
      assert.deepEqual(host.desk.startedNames(), ["dev", "docs"], "the one picked now and the one picked before");
      assert.equal(host.hasPage(), lists === 4 && !isCommand);
    }
  }
});

test("after Escape in one of several lists the next one opens, for a command as well", async (t) => {
  const host = await open(t, { ports: { 3000: "", 3001: "" } });
  void host.command("harbour.startExpected");
  await until(() => host.picks.length === 1);
  await host.answer(host.picks[0].items);
  host.command(LEAVE);
  await host.answer(undefined);
  assert.deepEqual(host.picks.slice(1).map(({ options }) => options.title), ["Start port 3000", "Start port 3001"]);
});

test("a list that fails gives the keyboard back", async (t) => {
  for (const message of [{ type: "chooseStart", port: 3000 }, { type: "startMissing" }]) {
    const host = await open(t, { pick: (items) => items });
    host.desk.tasks = () => { throw new Error("no tasks today"); };
    await host.send(message);
    await until(() => host.notices.length);
    assert.deepEqual(host.notices, [["error", "Nothing was started: no tasks today"]]);
    assert.equal(host.hasPage(), true, message.type);
  }
});

test("a list that closes because there is nothing in it gives the keyboard back", async (t) => {
  const host = await openProject(t, { tasks: () => [], pick: async (items) => { await items; } });
  await host.send({ type: "chooseStart", port: 3000 });
  await settle();
  assert.match(host.notices.at(-1)[1], /Nothing was found that could start port 3000/);
  assert.notEqual(host.view.shown, undefined);
});

test("Escape has a word of ours only in a list of ours, and nobody finds it in the palette", async (t) => {
  assert.deepEqual(keybindings, ["escape", "shift+escape"].map((key) => ({
    // The list of Tidy Up stays open while a file has the keyboard, and Escape there is not about the page.
    key, when: `inQuickInput && ${KEY}`, command: "runCommands",
    args: { commands: ["workbench.action.closeQuickOpen", LEAVE] }
  })));
  assert.ok(!commands.some(({ command }) => command === LEAVE));
  const host = await open(t);
  assert.ok(host.commandNames().includes(LEAVE));
  void host.command("harbour.findPort");
  await until(() => host.picks.length === 1);
  assert.ok(!host.context[KEY], "nothing depends on what closes this one");
  await host.list(LISTS[0][0]);
  assert.equal(host.context[KEY], true);
  await host.list(LISTS[3][0]);
  host.lists[1]();
  await settle();
  assert.equal(host.context[KEY], true, "another one has taken its place");
  await host.answer([]);
  assert.equal(host.context[KEY], false);
  await host.command(LEAVE);
  await flush();
});
