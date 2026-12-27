import assert from "node:assert/strict";
import test from "node:test";
import { listener, listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { styles } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const {
  createElement, posted, text, find, buttons, labels,
  HelpDialog, ScopeButtons, SelectedSocket, SocketsTab, SettingsTab, TidyUp, ZoomControls, filterSockets, groupSockets,
  readAudioSettings, readSceneSettings
} = loadWebview(`
  export { HelpDialog } from "./HelpDialog";
  export { ScopeButtons } from "./inspector/controls";
  export { filterSockets, groupSockets } from "./inspector/sockets";
  export { SelectedSocket } from "./inspector/SelectedSocket";
  export { SocketsTab, TidyUp } from "./inspector/SocketsTab";
  export { SettingsTab } from "./inspector/SettingsTab";
  export { ZoomControls } from "./harbor/ZoomControls";
  export { readAudioSettings, readSceneSettings } from "./settings";
`);

const inProject = listener({ project: "shop", project_root: "/srv/shop" });
const select = (conn, conns = [conn], published) => SelectedSocket({ conn, conns, expected: [], published, onClear() {} });

test("a selected socket offers what can work and leaves the rest out", () => {
  const forward = listenerAt(9000, { forward: { kind: "ssh", target_port: 80 } });
  for (const [conn, conns, expected] of [
    [inProject, [inProject], ["Open in browser", "Copy address", "Open project folder", "Open terminal", "Watch port", "Mark as forward", "Stop process", "Back to list"]],
    [listener(), [listener()], ["Open in browser", "Copy address", "Watch port", "Mark as forward", "Stop process", "Back to list"]],
    [listenerAt(6379), [], ["Copy address", "Watch port", "Mark as forward", "Stop process", "Back to list"]],
    [listener({ pid: null }), [], ["Open in browser", "Copy address", "Watch port", "Mark as forward", "Back to list"]],
    [forward, [forward], ["Open in browser", "Copy address", "Watch port", "Back to list"]],
    [listener({ watched: true }), [], ["Open in browser", "Copy address", "End watch", "Mark as forward", "Stop process", "Back to list"]],
    [listener(), [listener(), forward], ["Open in browser", "Copy address", "Watch port", "Mark as forward", "Back to list"]],
    [listener({ proto: "UDP", clients: undefined }), [], ["Stop process", "Back to list"]]
  ]) assert.deepEqual(labels(select(conn, conns)), expected);
});

test("a button names the row it was drawn for and carries no path, address to open or command", () => {
  const { proto, ipv6, local, remote, pid, process, user } = inProject;
  for (const [label, action] of [["Open in browser", "open"], ["Copy address", "copy"],
    ["Open project folder", "folder"], ["Open terminal", "terminal"], ["Stop process", "stop"]]) {
    posted.length = 0;
    buttons(select(inProject)).find((button) => text(button) === label).props.onClick();
    assert.deepEqual(posted, [{ type: "rowAction", action, proto, ipv6, local, remote, pid, process, user }]);
  }
});

const web = {
  id: "c0de".repeat(16), name: "shop-web-1", image: "shop/web:1", state: "running", status: "Up 2 minutes",
  ports: [{ host_ip: "0.0.0.0", host_port: 8080, container_port: 80, proto: "TCP" }]
};
const engine = { pid: 900, process: "com.docker.backend", container_engine: "docker" };
const publishedRow = listener({ port: 8080, local: "*:8080", ...engine });

test("a watch begins and ends with one button, which keeps its place and with it the keyboard", () => {
  // React keeps an element only for the same key, and the browser keeps the focus only on one that does not move.
  const actions = (watched) => find(select(listener({ project_root: "/srv/shop", watched })), "div")
    .find(({ props }) => props.className === "row-actions").props.children.map(({ key, props }) => [key, props.label]);
  const [before, after] = [actions(undefined), actions(true)];
  const place = before.findIndex(([, label]) => label === "Watch port");
  assert.equal(after[place][1], "End watch");
  assert.deepEqual(after.map(([key]) => key), before.map(([key]) => key));
});

test("a published port names its container and offers to stop that, never Docker itself", () => {
  const details = select(publishedRow, [publishedRow], { container: web, port: 80 });
  assert.deepEqual(labels(details), ["Open in browser", "Copy address", "Watch port", "Mark as forward", "Stop container", "Back to list"]);
  assert.match(text(details), /containershop-web-1.*imageshop\/web:1.*routeContainer → 80/);
  posted.length = 0;
  buttons(details).find((button) => text(button) === "Stop container").props.onClick();
  assert.equal(posted[0].action, "stopContainer");
  assert.ok(!JSON.stringify(posted).includes(web.id), "the host finds the container by itself");

  const stopping = select(publishedRow, [publishedRow], { container: { ...web, busy: "stop" }, port: 80 });
  const button = buttons(stopping).find((each) => text(each) === "Stopping…");
  assert.equal(button.props["aria-disabled"], true);
  posted.length = 0;
  button.props.onClick();
  assert.deepEqual(posted, []);

  const nameless = select(publishedRow);
  assert.deepEqual(labels(nameless), ["Open in browser", "Copy address", "Watch port", "Mark as forward", "Back to list"]);
  assert.match(text(nameless), /This process runs every container/);
  const unowned = { pid: null, process: "?" };
  const marked = listenerAt(9000, { ...unowned, marked: true, forward: { kind: "marked" } });
  assert.match(text(select(marked)), /Stop forwarding/);
  assert.doesNotMatch(text(select(listener(unowned), [listener(unowned), marked])), /Stop forwarding/, "two unknown owners need not be one");
});

test("the list of ports shows a port under its container's name and finds it by that name", () => {
  const list = (filterText, rows = [publishedRow, listener()]) => text(createElement(SocketsTab, {
    snapshot: { conns: rows }, containers: [web], expected: [], selected: null, filterText, setFilterText() {}, onSelect() {}
  }));
  assert.match(list(""), /8080shop-web-1IdleContainer → 80 · Network/);
  assert.match(list("shop-web"), /1 port8080shop-web-1/);
  assert.match(list("container →"), /1 port8080shop-web-1/);
  assert.match(list("backend"), /1 port8080shop-web-1/, "the process still finds it");
  const dns = listener({ port: 53, local: "*:53", proto: "UDP", clients: undefined, ...engine });
  const resolver = { ...web, name: "dns", ports: [{ host_ip: "0.0.0.0", host_port: 53, container_port: 5353, proto: "UDP" }] };
  assert.match(text(createElement(SocketsTab, {
    snapshot: { conns: [dns] }, containers: [resolver], expected: [], selected: null, filterText: "", setFilterText() {}, onSelect() {}
  })), /53dnsContainer → 5353 · UDP/);
});

const NOW = 1_790_000_000_000;
const HOUR = 3_600_000;
const leftover = listenerAt(5190, { project: "old-shop", project_root: "/srv/old", started_at: NOW - 73 * HOUR, leftover: true });
const tab = (conns, filterText = "") => text(createElement(SocketsTab, {
  snapshot: { ts: NOW, conns }, containers: [], expected: [], selected: null, filterText, setFilterText() {}, onSelect() {}
}));

test("a row says how old its process is, and that it was left over", async (t) => {
  assert.match(tab([leftover]), /5190node · old-shopLeftover3 days old · Localhost/);
  for (const [started_at, clients, expected] of [
    [NOW - 30_000, 0, "Idleunder 1 min old · "], [NOW - HOUR + 1, 2, "2 clients59 min old · "],
    [NOW - 47.9 * HOUR, undefined, "Unknown47 h old · "], [NOW - 48 * HOUR, 0, "Idle2 days old · "],
    [undefined, 0, "Idle"], [NOW + 60_000, 0, "Idle"]
  ]) assert.ok(tab([listener({ started_at, clients })]).endsWith(`3000node${expected}Localhost`), expected);
  const datagram = listener({ proto: "UDP", clients: undefined, started_at: NOW - HOUR });
  assert.match(tab([datagram]), /3000nodeUDP · 1 h old$/);
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true });
  const conns = [listenerAt(4000, { clients: undefined }), datagram];
  await page.say({ type: "snapshot", data: { ts: NOW, scan_ms: 1, listening_only: true, conns } });
  assert.deepEqual(page.all(".state").map(textOf), ["Unknown", ""]);
  for (const row of page.all(".row")) assert.equal(row.querySelector("svg"), null);
});

test("the details of a socket name its age, and why it counts as left over", () => {
  const details = (conn) => text(SelectedSocket({ conn, conns: [conn], expected: [], now: NOW, onClear() {} }));
  assert.match(details(leftover), /started3 days ago.*Leftover: its project is not open in any window that Port Harbour knows of, /);
  assert.doesNotMatch(details({ ...leftover, leftover: undefined }), /leftover/i);
  assert.doesNotMatch(details(listener()), /started/);
});

test("leftovers have a filter of their own, are counted there and are found by that word", () => {
  const [young, forward] = [listener(), listenerAt(9000, { forward: { kind: "ssh" } })];
  assert.deepEqual(filterSockets([young, leftover, forward], new Map(), "Leftover", ""), [leftover]);
  assert.deepEqual(filterSockets([young, leftover, forward], new Map(), "All", "leftover"), [leftover]);
  assert.match(tab([young, leftover]), /IdleLeftover 12 ports/);
  assert.match(tab([young]), /IdleLeftover1 port/);
  const scopes = ScopeButtons({ label: "", scopes: ["All", "Leftover"], counts: { Leftover: 2 }, value: "All", onChange() {} });
  assert.deepEqual(labels(scopes), ["All", "Leftover 2"]);

  const [button] = buttons(TidyUp());
  assert.equal(text(button), "Tidy up…");
  posted.length = 0;
  button.props.onClick();
  assert.deepEqual(posted, [{ type: "tidyUp" }]);
});

test("the help names every vessel", () => {
  const help = text(createElement(HelpDialog, { onClose() {} }));
  for (const name of ["Trawler", "Sailing boat", "Ferry", "Tanker", "Freighter", "Yacht", "Ghost ship"]) {
    assert.ok(help.includes(`${name} `), name);
  }
  assert.match(help, /Leftover: [^:]* not open in any window that Port Harbour knows of/);
});

/** The Settings tab's radio groups by name, each with its options and the one that is checked. */
function pickers(sceneSettings, onSceneChange = () => {}) {
  const tab = SettingsTab({ sceneSettings, audioSettings: readAudioSettings(), onSceneChange, onAudioChange() {} });
  return Object.fromEntries(find(tab, "fieldset").map((group) => {
    assert.equal(group.props.className, "choices");
    const options = find(group, "label").map((label) => ({ name: text(label), input: find(label, "input")[0].props }));
    return [text(find(group, "legend")[0]), options];
  }));
}

test("ports come under the folder of their project, and all others after them", () => {
  const at = (port, project_root) => listenerAt(port, { project_root });
  const [web, api, loose] = [at(3000, "/srv/shop"), at(4000, "/srv/shop"), at(5173)];
  for (const [rows, expected] of [
    [[loose, web, api], [["shop", [3000, 4000]], ["Without a project", [5173]]]],
    [[loose], [["", [5173]]]],
    [[web, at(4000, "/home/dev/shop")], [["/srv/shop", [3000]], ["/home/dev/shop", [4000]]]],
    [[], []]
  ]) assert.deepEqual(groupSockets(rows).map(({ name, sockets }) => [name, sockets.map(({ port }) => port)]), expected);
});

test("the Settings tab offers every theme and weather and shows the current ones", () => {
  const groups = pickers(readSceneSettings({ theme: "caribbean", weather: "fog" }));
  assert.deepEqual(Object.entries(groups).map(([group, options]) => [group, options.map(({ name }) => name)]), [
    ["Theme", ["mediterranean", "tokyo", "caribbean", "scandinavian"]],
    ["Weather", ["clear", "rain", "storm", "fog"]]
  ]);
  assert.match(styles("controls.css"), /\.choices label \{[^}]*text-transform: capitalize;/);
  const options = Object.values(groups).flat();
  assert.ok(options.every(({ input }) => input.type === "radio"));
  assert.deepEqual(options.filter(({ input }) => input.checked).map(({ name }) => name), ["caribbean", "fog"]);
  const names = Object.values(groups).map((group) => [...new Set(group.map(({ input }) => input.name))]);
  assert.ok(names.every(({ length }) => length === 1) && names[0][0] !== names[1][0], "arrow keys move within one group");
});

test("a theme or weather applies at once, changes nothing else and survives being saved", () => {
  const scene = readSceneSettings({ heatMap: true, networkGraph: true });
  for (const group of ["Theme", "Weather"]) {
    for (const { name } of pickers(scene)[group]) {
      const changes = [];
      pickers(scene, (next) => changes.push(next))[group].find((option) => option.name === name).input.onChange();
      assert.deepEqual(changes, [{ ...scene, [group.toLowerCase()]: name }]);
      assert.deepEqual(readSceneSettings(JSON.parse(JSON.stringify(changes[0]))), changes[0]);
    }
  }
});

test("the zoom buttons say what they do, and do it", () => {
  const done = [];
  const controls = ZoomControls({ zoomBy: (step) => done.push(Math.sign(step)), reset: () => done.push("reset") });
  assert.deepEqual(buttons(controls).map(({ props }) => props["aria-label"]), ["Zoom out", "Reset zoom", "Zoom in"]);
  for (const { props } of buttons(controls)) props.onClick();
  assert.deepEqual(done, [-1, "reset", 1]);
});
