import assert from "node:assert/strict";
import test from "node:test";
import { container, printed } from "./extension-host.mjs";
import { styles } from "./theme.mjs";
import { loadWebview } from "./webview.mjs";

const {
  createElement, renderToStaticMarkup, posted, text, buttons, labels,
  ContainerItem, DockerTab, HarbourControls, createLayout, groupContainers, parseContainers
} = loadWebview(`
  export { ContainerItem } from "./inspector/ContainerItem";
  export { DockerTab } from "./inspector/DockerTab";
  export { HarbourControls } from "./HarbourControls";
  export { createLayout, groupContainers } from "./inspector/containers";
  export { parseContainers } from "../../src/dockerOutput";
`);

const id = (nth) => nth.toString(16).padStart(64, "0");
const stopped = { state: "exited", status: "Exited (0) 3 weeks ago", ports: "" };
/** Containers as the host sends them after Docker printed these. Each gets an ID of its own. */
const read = (...containers) => parseContainers(printed(containers.map((extra, nth) => container({ id: id(nth + 1), ...extra }))));
const readOne = (extra) => read(extra)[0];
const answer = (containers) => ({ available: true, containers, images: [{}, {}, {}], scan_ms: 1 });

function draw(docker, { enabled = true, filterText = "" } = {}) {
  const html = renderToStaticMarkup(createElement(DockerTab, { docker, enabled, filterText, setFilterText() {}, recentEvents: [] }));
  const all = (pattern) => [...html.matchAll(pattern)].map(([, inner]) => inner.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
  return {
    html,
    text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " "),
    headings: all(/<h3[^>]*>(.*?)<\/h3>/g),
    // A heading's button is inside it, so what is left after the headings are the containers.
    rows: [...html.replace(/<h3.*?<\/h3>/g, "").matchAll(/<button[^>]*aria-expanded="false"[^>]*>(.*?)<\/button>/g)]
      .map(([, inner]) => inner.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()),
    scopes: all(/<button[^>]*aria-pressed="[a-z]+"[^>]*>(.*?)<\/button>/g)
  };
}

const shop = [
  { name: "shop-db-1", service: "db", ...stopped },
  { name: "shop-web-1" },
  { name: "blog-web-1", project: "blog", ...stopped },
  { name: "old", project: "", service: "", ...stopped },
  { name: "scratch", project: "", service: "", status: "Up 3 hours", ports: "" },
  { name: "api-10", project: "api", service: "api", status: "Up 3 hours", ports: "" },
  { name: "api-2", project: "api", service: "api", status: "Up 3 hours", ports: "" }
];

test("containers are listed by Compose project, the stopped ones too, and what runs comes first", () => {
  const { headings, rows, scopes, html, text } = draw(answer(read(...shop)));
  assert.deepEqual(headings, ["api 2 of 2 running", "shop 1 of 2 running", "No project 1 of 2 running", "blog 0 of 1 running"]);
  assert.deepEqual(rows, [
    "api-2 Up 3 hours", "api-10 Up 3 hours",
    "shop-web-1 healthy Up 2 minutes 8080 → 80", "shop-db-1 Exited (0) 3 weeks ago",
    "scratch Up 3 hours", "old Exited (0) 3 weeks ago",
    "blog-web-1 Exited (0) 3 weeks ago"
  ]);
  assert.deepEqual(scopes, ["All 7", "Running 4", "Stopped 3"]);
  assert.match(html, /<h2>7 containers<\/h2>/);
  assert.match(html, /<input [^>]*aria-label="Filter containers"/);
  assert.match(html, /role="group" aria-label="Show containers"/);
  assert.match(text, /7 containers 3 images/);
  assert.deepEqual(draw(answer(read({ project: "", service: "" }))).headings, [], "without any project there is nothing to group");
});

test("the name of a project stands out from how many of it run, also while somebody searches", () => {
  const css = styles("inspector/lists.css");
  assert.match(css, /^\.fold-heading \.fold > span:first-of-type \{ font-weight: 700; \}/m);
  for (const filterText of ["", "shop"]) {
    assert.match(draw(answer(read(...shop)), { filterText }).html, /<(button|span) class="fold"[^>]*>(<svg.*?<\/svg>)?<span>shop<\/span><span class="ok">1 of 2 running<\/span><\/\1>/);
  }
});

test("a row says in words how its container is and where it answers", () => {
  for (const [extra, expected] of [
    [{}, "healthy Up 2 minutes 8080 → 80"],
    [{ status: "Up 2 minutes (unhealthy)" }, "unhealthy Up 2 minutes 8080 → 80"],
    [{ status: "Up 3 seconds (health: starting)" }, "health: starting Up 3 seconds 8080 → 80"],
    [{ state: "paused", status: "Up 15 seconds (Paused)" }, "Up 15 seconds (Paused) 8080 → 80"],
    [{ state: "restarting", status: "Restarting (1) 5 seconds ago", ports: "" }, "Restarting (1) 5 seconds ago"],
    [{ ports: "127.0.0.1:5300->53/udp, 80/tcp" }, "healthy Up 2 minutes 127.0.0.1:5300 → 53/udp"],
    [{ ports: "[::1]:3000-3002->3000-3002/tcp" }, "healthy Up 2 minutes [::1]:3000-3002 → 3000-3002"],
    [{ ports: "0.0.0.0:1->1/tcp, 0.0.0.0:2->2/tcp, 0.0.0.0:3->3/tcp, 0.0.0.0:4->4/tcp, 0.0.0.0:5->5/tcp" },
      "healthy Up 2 minutes 1 → 1 2 → 2 3 → 3 2 more"]
  ]) assert.deepEqual(draw(answer(read(extra))).rows, [`shop-web-1 ${expected}`]);
  const busy = { ...readOne(), busy: "stop" };
  assert.deepEqual(draw(answer([busy])).rows, ["shop-web-1 healthy Stopping… 8080 → 80"]);
  const { html } = draw(answer(read({ name: '<img src="x">', project: "<b>", image: "$(alert)" })));
  assert.doesNotMatch(html, /<img|<b>/);
});

test("nothing changes its place or folds while the tab is open", () => {
  const names = (groups) => groups.map(({ project, containers }) => [project, ...containers.map(({ name }) => name)].join(" "));
  const layout = createLayout();
  const group = (containers) => groupContainers(containers, containers, layout);
  const before = names(group(read(...shop)));
  const after = shop.map((each) => ({ ...each, ...(each.ports === "" && !each.status.startsWith("Up") ? { state: "running", status: "Up 1 second" } : stopped) }));
  assert.deepEqual(names(group(read(...after))), before);

  const added = read(...shop, { name: "shop-api-1" }, { name: "atlas-web-1", project: "atlas" }, { name: "shop-aaa-1", ...stopped });
  assert.deepEqual(names(group(added)), [
    "api api-2 api-10", "atlas atlas-web-1", "shop shop-api-1 shop-web-1 shop-aaa-1 shop-db-1", " scratch old", "blog blog-web-1"
  ]);
});

/** A hundred stopped containers in 25 projects, and one project that runs. */
const many = [
  ...Array.from({ length: 100 }, (_, nth) => ({
    name: `site${nth >> 2}-part${nth % 4}-1`, project: `site${nth >> 2}`, service: `part${nth % 4}`, image: "site:1", ...stopped
  })),
  { name: "shop-web-1" }
];

test("a long list folds the projects that do not run, and a filter finds what is in them", () => {
  const all = draw(answer(read(...many)));
  assert.equal(all.headings.length, 26);
  assert.deepEqual(all.rows, ["shop-web-1 healthy Up 2 minutes 8080 → 80"]);
  assert.deepEqual(all.headings.slice(0, 4).map((heading) => heading.split(" ")[0]), ["shop", "site0", "site1", "site2"]);
  assert.equal(all.html.match(/<h3[^>]*><button[^>]*aria-expanded="true"/g).length, 1);
  assert.equal(all.html.match(/<h3[^>]*><button[^>]*aria-expanded="false"/g).length, 25);
  assert.equal(draw(answer(read(...shop))).rows.length, shop.length, "a short list needs no folding");

  for (const [filterText, headings, names] of [
    ["site7-part2", ["site7 0 of 4 running"], ["site7-part2-1"]],
    ["  SITE7 ", ["site7 0 of 4 running"], ["site7-part0-1", "site7-part1-1", "site7-part2-1", "site7-part3-1"]],
    ["shop/web:1", ["shop 1 of 1 running"], ["shop-web-1"]],
    ["healthy", ["shop 1 of 1 running"], ["shop-web-1"]],
    ["8080", ["shop 1 of 1 running"], ["shop-web-1"]]
  ]) {
    const found = draw(answer(read(...many)), { filterText });
    assert.deepEqual([found.headings, found.rows.map((row) => row.split(" ")[0])], [headings, names], filterText);
    assert.doesNotMatch(found.html, /<h3[^>]*><button/, "what was searched for cannot be folded away");
  }
  assert.deepEqual(draw(answer(read(...many)), { filterText: "part2" }).scopes, ["All 25", "Running 0", "Stopped 25"]);
});

test("without containers the tab says why, in Docker's own words if there are any", () => {
  const error = "Cannot connect to the Docker daemon at tcp://127.0.0.1:1. Is the docker daemon running?";
  for (const [docker, options, expected] of [
    [null, { enabled: false }, /turned off.*harbour\.docker/i],
    [answer(read({})), { enabled: false }, /turned off.*harbour\.docker/i],
    [null, {}, /Looking for Docker/],
    [{ available: false, error, containers: [], images: [], scan_ms: 1 }, {}, /not available.*Cannot connect to the Docker daemon at tcp:\/\/127\.0\.0\.1:1\. Is the docker daemon running\?/],
    [answer([]), {}, /No containers yet/],
    [answer(read({})), { filterText: "nowhere" }, /No matching containers/]
  ]) {
    const tab = draw(docker, options);
    assert.match(tab.text, expected);
    assert.deepEqual([tab.headings, tab.rows], [[], []]);
  }
  const footer = (props) => text(createElement(HarbourControls, { status: "live", docker: null, muted: false, dockerEnabled: true, onToggleMute() {}, onHelp() {}, ...props }));
  assert.match(footer({}), /Docker · not detected/);
  assert.match(footer({ dockerEnabled: false }), /Docker · off/);
});

const unfold = (each) => ContainerItem({ container: each, open: true, onToggle() {} });
const act = (each, label) => {
  posted.length = 0;
  buttons(unfold(each)).find((button) => text(button) === label).props.onClick();
  return [...posted];
};

test("an unfolded container offers what its state allows, one button for each page", () => {
  const web = "shop-web-1healthyUp 2 minutes8080 → 80";
  for (const [extra, expected] of [
    [{}, [web, "Open in browser", "Follow logs", "Restart", "Stop"]],
    [{ ports: "0.0.0.0:8080->80/tcp, 0.0.0.0:8443->443/tcp, 0.0.0.0:5432->5432/tcp" },
      ["shop-web-1healthyUp 2 minutes8080 → 808443 → 4435432 → 5432", "Open port 8080", "Open port 8443", "Follow logs", "Restart", "Stop"]],
    [{ state: "paused", status: "Up 15 seconds (Paused)" }, ["shop-web-1Up 15 seconds (Paused)8080 → 80", "Follow logs", "Restart", "Stop"]],
    [stopped, ["shop-web-1Exited (0) 3 weeks ago", "Start", "Follow logs"]],
    [{ ...stopped, state: "created", status: "Created" }, ["shop-web-1Created", "Start"]],
    [{ ...stopped, state: "dead", status: "Dead" }, ["shop-web-1Dead"]]
  ]) assert.deepEqual(labels(unfold(readOne(extra))), expected);
  assert.match(text(unfold(readOne({ ports: "0.0.0.0:8080->80/tcp, 9000/tcp" }))), /imageshop\/web:1.*serviceweb.*ports8080 → 80, 9000 not published.*id0{12}/);
  assert.deepEqual(labels(ContainerItem({ container: readOne(), open: false, onToggle() {} })), [web]);
});

test("each button names its action and the container's full ID, and nothing else that came from Docker", () => {
  const message = { type: "containerAction", id: id(1) };
  const two = readOne({ ports: "0.0.0.0:8080->80/tcp, 0.0.0.0:8443->443/tcp" });
  assert.deepEqual(act(two, "Open port 8443"), [{ ...message, action: "open", port: 8443 }]);
  for (const [extra, label, action] of [[{}, "Follow logs", "logs"], [{}, "Restart", "restart"], [{}, "Stop", "stop"], [stopped, "Start", "start"]]) {
    assert.deepEqual(act(readOne(extra), label), [{ ...message, action }]);
  }
});

test("while Docker works on a container its buttons say so, keep the keyboard and send nothing", () => {
  for (const [state, busy, waiting, also] of [[{}, "stop", "Stopping…", "Restart"], [{}, "restart", "Restarting…", "Stop"], [stopped, "start", "Starting…"]]) {
    const each = { ...readOne(state), busy };
    for (const label of [waiting, also].filter(Boolean)) {
      const button = buttons(unfold(each)).find((found) => text(found) === label);
      assert.deepEqual([button.props["aria-disabled"], button.props.disabled], [true, undefined], label);
      assert.deepEqual(act(each, label), []);
    }
    assert.equal(act(each, "Follow logs").length, 1);
  }
});
