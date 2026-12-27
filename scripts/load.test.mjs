// What a server takes of the computer: on the wire, in the list of sockets and in the details.
import assert from "node:assert/strict";
import test from "node:test";
import { frame, listener, listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { loadWebview } from "./webview.mjs";

const { SelectedSocket, text, validSnapshot } = loadWebview(`
  export { validSnapshot } from "../../src/listeners";
  export { SelectedSocket } from "./inspector/SelectedSocket";
`);

const load = (megabytes, cpu_percent, processes = 1) => ({ memory_bytes: megabytes * 1e6, processes, cpu_percent });

test("a load passes with what is known, and a broken one drops the frame", () => {
  const passes = (load) => validSnapshot(frame(listener({ load })));
  const least = { memory_bytes: 1, processes: 1 };
  for (const each of [undefined, least, { ...least, cpu_percent: 0 }, { ...load(480, 400, 5), threads: 12 }]) {
    assert.ok(passes(each), JSON.stringify(each));
  }
  for (const each of [
    null, 5, "5", [], {}, { memory_bytes: 1 }, { processes: 1 },
    ...[0, -1, 1.5, "1", null, 2 ** 53].flatMap((wrong) => [{ ...least, memory_bytes: wrong }, { ...least, processes: wrong }]),
    ...[-1, 0.5, "1", null].map((wrong) => ({ ...least, cpu_percent: wrong }))
  ]) assert.ok(!passes(each), JSON.stringify(each));
});

/** The inspector's list, as it follows one scan after the other. */
async function openList(t, ...rows) {
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true });
  const scan = (...rows) => page.say({ type: "snapshot", data: frame(...rows) });
  await page.say({ type: "controls", muted: false, visible: true, closed: false, docker: true });
  await scan(...rows);
  const buttons = () => page.all("button").filter((button) => /^\d/.test(textOf(button)));
  return Object.assign(page, {
    scan, buttons,
    ports: () => buttons().map((button) => parseInt(textOf(button))),
    headings: () => page.all("h3").map(textOf),
    /** The groups of buttons that choose something for the list. */
    choices: () => page.all("[role]").map((group) => group.getAttribute("aria-label")).filter((name) => /^(Show|Sort) sockets$/.test(name))
  });
}

/** What stands on an element, with every space as a usual one. */
const shownOn = (node) => textOf(node).replaceAll("\u00a0", " ");

/** What a screen reader calls an element. */
function nameOf(node) {
  if (node.nodeType === 3) return node.nodeValue;
  return node.getAttribute("aria-hidden") === "true" ? "" : node.textContent ?? node.children.map(nameOf).join("");
}

test("a row shows both numbers, and a screen reader hears them after its name", async (t) => {
  const page = await openList(t, listenerAt(3000, { load: load(480, 85, 5) }), listenerAt(3001, { load: load(1200) }), listenerAt(3002));
  const [busy, once, unknown] = page.buttons();
  assert.match(shownOn(busy), /480 MB · 85% of one core/);
  assert.match(textOf(busy), /480\u00a0MB · 85%\u00a0of\u00a0one\u00a0core/, "no line ends within a number");
  assert.equal(busy.getAttribute("aria-description"), "480 MB of memory, 85% of one core");
  assert.match(shownOn(once), /1\.2 GB(?! ·)/);
  assert.equal(once.getAttribute("aria-description"), "1.2 GB of memory");
  assert.equal(unknown.getAttribute("aria-description"), null);
  assert.equal(textOf(unknown), nameOf(unknown));

  const names = page.buttons().map(nameOf);
  await page.scan(listenerAt(3000, { load: load(500, 90, 6) }), listenerAt(3001, { load: load(1300, 5) }), listenerAt(3002));
  assert.deepEqual(page.buttons().map(nameOf), names);
  assert.ok(names.every((name) => !/MB|GB|%/.test(name)), names.join());
});

test("nobody is told of each change on the row that has the keyboard", async (t) => {
  const rows = (cpu) => [3000, 3001].map((port) => listenerAt(port, { load: load(480, cpu) }));
  const page = await openList(t, ...rows(10));
  const described = () => page.buttons().map((button) => button.getAttribute("aria-description").match(/\d+%/)[0]);
  page.buttons()[0].focus();
  await page.scan(...rows(20));
  assert.deepEqual(described(), ["10%", "20%"]);
  assert.match(textOf(page.buttons()[0]), /20%/, "the eye sees it");
  page.buttons()[1].focus();
  await page.scan(...rows(30));
  assert.deepEqual(described(), ["30%", "20%"]);
});

test("the heaviest server is on top, equal ones go by port, and those without a number come last", async (t) => {
  const inShop = { project: "shop", project_root: "/srv/shop" };
  const rows = [
    listenerAt(3000, { ...inShop, load: load(90, 0) }), listenerAt(3001), listenerAt(3002, { load: load(1200, 40) }),
    listenerAt(3003, { load: load(90, 40) }), listenerAt(3004, { ...inShop, load: load(480) })
  ];
  const page = await openList(t, ...rows);
  assert.deepEqual(page.headings(), ["shop", "Other sockets"]);
  assert.deepEqual(page.ports(), [3000, 3004, 3001, 3002, 3003]);
  for (const [order, ports] of [
    ["By memory", [3002, 3004, 3000, 3003, 3001]], ["By CPU", [3002, 3003, 3000, 3001, 3004]]
  ]) {
    await page.press(order);
    assert.deepEqual([page.ports(), page.headings()], [ports, []], order);
    const chosen = page.all("button").filter((button) => /^By /.test(textOf(button)) && button.getAttribute("aria-pressed") === "true");
    assert.deepEqual(chosen.map(textOf), [order]);
  }
  await page.scan(...rows.map((row) => row.port === 3000 ? { ...row, load: load(90, 95) } : row));
  assert.deepEqual(page.ports(), [3000, 3002, 3003, 3001, 3004], "the order stays chosen");
  await page.press("By project");
  assert.deepEqual(page.headings(), ["shop", "Other sockets"]);
});

test("while no load is known there is nothing to sort by, and the list is by project", async (t) => {
  const inShop = listenerAt(3000, { project: "shop", project_root: "/srv/shop" });
  const page = await openList(t, inShop, listenerAt(3001));
  assert.deepEqual(page.choices(), ["Show sockets"]);
  await page.scan(inShop, listenerAt(3001, { load: load(90) }));
  assert.deepEqual(page.choices(), ["Show sockets", "Sort sockets"]);
  await page.press("By memory");
  assert.deepEqual([page.ports(), page.headings()], [[3001, 3000], []]);
  await page.scan(inShop, listenerAt(3001));
  assert.deepEqual([page.choices(), page.headings()], [["Show sockets"], ["shop", "Other sockets"]]);
});

test("the keyboard of a server that ends goes to what stands before it now", async (t) => {
  const page = await openList(t, listenerAt(3000, { load: load(90, 95) }), listenerAt(3001, { load: load(90, 40) }), listenerAt(3002, { load: load(90, 10) }));
  await page.press("By CPU");
  page.buttons()[1].focus();
  const calmer = [listenerAt(3000, { load: load(90, 0) }), listenerAt(3002, { load: load(90, 10) })];
  await page.scan(...calmer, listenerAt(3001, { load: load(90, 40) }));
  assert.deepEqual(page.ports(), [3001, 3002, 3000]);
  assert.match(textOf(page.document.activeElement), /^3001/);
  await page.scan(...calmer);
  assert.equal(page.document.activeElement.getAttribute("aria-label"), "Filter sockets");
});

const details = (conn, ...others) => text(SelectedSocket({ conn, conns: [conn, ...others], expected: [], onClear() {} }));

test("the details say what the numbers mean", () => {
  const alone = details(listener({ load: load(480, 85) }));
  assert.match(alone, /memory480 MBcpu85% of one core/);
  assert.doesNotMatch(alone, /These numbers|same process/);
  // Several can hold one port, and each of them can have started others.
  assert.match(
    details(listener({ load: load(480, 400, 5) })),
    /cpu400% of one coreThese numbers are for 5 processes: those at this port and all that they started\. Memory that they share counts for each of them\./
  );
  assert.match(
    details(listener({ load: load(480, 0) }), listenerAt(9229), listenerAt(4000), listenerAt(5000, { pid: 7 })),
    /The same process also has ports 4000, 9229\./
  );
  // One scan tells no processor time, and a hidden process nothing at all.
  assert.doesNotMatch(details(listener({ load: load(480) })), /cpu/);
  assert.doesNotMatch(details(listener()), /memory|cpu|same process/);
});

test("the ends of connections are no ports that a server has", () => {
  const toDatabase = listenerAt(54321, { state: "ESTABLISHED", remote: "192.0.2.5:5432", clients: undefined });
  const lookup = listenerAt(54322, { proto: "UDP", clients: undefined });
  assert.doesNotMatch(details(listener({ load: load(480, 0) }), toDatabase, lookup), /same process/);
});

test("a size has two digits that count, as the scanner sends it", () => {
  for (const [bytes, label] of [
    [900_000, "0.9 MB"], [2_600_000, "2.6 MB"], [45e6, "45 MB"], [480e6, "480 MB"], [950e6, "950 MB"],
    [1e9, "1 GB"], [1.2e9, "1.2 GB"], [64e9, "64 GB"], [110e9, "110 GB"]
  ]) assert.ok(details(listener({ load: { memory_bytes: bytes, processes: 1 } })).includes(`memory${label}clients`), label);
});
