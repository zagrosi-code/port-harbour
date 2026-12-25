// The harbour without a mouse: what the keyboard and a screen reader find in the picture.
import assert from "node:assert/strict";
import test from "node:test";
import { sail, town } from "./scene-fleet.mjs";
import { listener, openHarbour } from "./scene-harness.mjs";
import { loadWebview } from "./webview.mjs";

const TS = Date.UTC(2026, 5, 16, 10);
const label = (element) => element.getAttribute("aria-label");

/** Opens a harbour and draws it once, so that there is something to reach. */
async function open(conns, { ts = TS, ...given } = {}) {
  const harbour = openHarbour();
  const { document, withRole } = harbour;
  const view = await harbour.visit({ snapshot: { ts, conns }, ...given });
  const draw = async (times = 1) => {
    let picture;
    for (let i = 0; i < times; i++) picture = view.frame();
    await view.settle();
    return picture;
  };
  const options = () => withRole("option");
  const named = (words) => {
    const option = options().find((option) => label(option).includes(words));
    assert.ok(option, `${words} can be reached`);
    return option;
  };
  await draw();
  return {
    ...harbour, ...view, draw, options, named,
    /** The words of what has the keyboard, or nothing if that has gone. */
    here: () => label(document.activeElement),
    /** As the Tab key does. */
    async enter() {
      options().find((option) => option.getAttribute("tabindex") === "0").focus();
      await view.settle();
    },
    /** As a screen reader does. */
    async goTo(words) {
      named(words).focus();
      await view.settle();
    },
    async scan(conns, seconds = 1) {
      await view.update({ snapshot: { ts: ts + seconds * 1000, conns } });
      await draw();
    }
  };
}

/** The lines of the tooltip in a picture, which is what is drawn last. */
function tooltip(picture) {
  const last = picture.slice(picture.lastIndexOf(".scale("));
  return [...last.matchAll(/fillText\((.*),[-\d.]+,[-\d.]+\)/g)].map(([, line]) => line);
}

/** The ports of the vessels as someone reads them: row by row from the quay, and from left to right. */
function inOrder(scene, conns) {
  return rows(scene, conns).flat().map(({ conn }) => conn.port);
}

function rows(scene, conns) {
  const byRow = Map.groupBy(sail(scene, conns).hits, ({ home }) => home.y);
  return [...byRow].sort(([one], [other]) => one - other).map(([, hits]) => hits.sort((a, b) => a.home.x - b.home.x));
}

const portOf = (words) => Number(/^port (\d+)/.exec(words)?.[1]);

const container = { id: "c1", name: "web", image: "nginx:1", state: "running", status: "Up 2 hours", ports: [] };
const withDocker = { docker: { containers: [container, { ...container, id: "c2", name: "db" }], images: [] } };

test("the harbour is one stop of the Tab key, and says what it is", async () => {
  const { withRole, options, canvas } = await open(town(12), withDocker);
  assert.deepEqual(withRole("listbox").map(label), ["Harbour"]);
  assert.deepEqual(withRole("group").map((group) => [label(group), group.children.length > 0]),
    [["Vessels", true], ["Buildings", true], ["Containers", true], ["Scenery", true]]);
  assert.equal(withRole("group")[0].children.length, 12);
  assert.deepEqual(new Set(options().map((option) => option.getAttribute("tabindex"))), new Set(["0", "-1"]));
  assert.equal(options().filter((option) => option.getAttribute("tabindex") === "0").length, 1);
  assert.equal(canvas.getAttribute("aria-hidden"), "true", "nobody hears of the picture twice");
});

test("arrows go through 40 vessels in the order of the picture, then to the buildings and all else", async () => {
  const conns = town(40);
  const { scene, enter, here, key, options } = await open(conns, withDocker);
  await enter();
  const heard = [here()];
  while (await key("ArrowRight") && here() !== heard.at(-1)) heard.push(here());
  assert.deepEqual(heard.slice(0, 40).map(portOf), inOrder(scene, conns));
  assert.deepEqual(heard, options().map(label), "nothing is left out");
  assert.match(heard[40], /listening ports/);
  assert.ok(heard.some((words) => words.includes("nginx:1")) && heard.some((words) => words.includes("fisherman")));

  await key("Home");
  assert.equal(here(), heard[0]);
  await key("ArrowLeft");
  assert.equal(here(), heard[0], "there is nothing before the first");
  await key("End");
  assert.equal(here(), heard.at(-1));
  await key("ArrowLeft");
  assert.equal(here(), heard.at(-2));
});

test("up and down go to the nearest in the next row", async () => {
  const conns = town(40);
  const { scene, goTo, here, key } = await open(conns, withDocker);
  const fleet = rows(scene, conns);
  assert.equal(fleet.length, 4);
  for (const [i, row] of fleet.entries()) {
    for (const { conn, home } of row) {
      for (const [arrow, next] of [["ArrowUp", fleet[i - 1]], ["ArrowDown", fleet[i + 1]]]) {
        await goTo(`port ${conn.port}`);
        await key(arrow);
        if (next) {
          const nearest = Math.min(...next.map((other) => Math.abs(other.home.x - home.x)));
          const found = next.find(({ conn }) => conn.port === portOf(here()));
          assert.ok(found, `${arrow} from ${conn.port} leads to ${here()}`);
          assert.equal(Math.abs(found.home.x - home.x), nearest);
        } else assert.match(here(), arrow === "ArrowUp" ? /listening port/ : /nginx:1/);
      }
    }
  }
});

test("up from a walker leads to the vessel that is nearest to him now", async () => {
  const conns = town(40);
  const { scene, goTo, key, here, draw, takeCalls } = await open(conns);
  const inFront = rows(scene, conns).at(-1);
  const nearest = () => {
    const { x, w } = scene.allScenicHits().find(({ key }) => key === "mailman");
    const distance = ({ home }) => Math.abs(home.x - x - w / 2);
    return inFront.reduce((best, hit) => distance(hit) < distance(best) ? hit : best).conn.port;
  };
  const before = nearest();
  for (let i = 0; i < 9; i++) {
    await draw(100);
    takeCalls("scenery");
  }
  assert.notEqual(nearest(), before, "he has walked on");
  await goTo("delivering mail");
  await key("ArrowUp");
  assert.equal(portOf(here()), nearest());
});

test("whatever is reached says what its tooltip says, and shows it", async () => {
  const conns = [
    listener(3000, "node", { framework: "Vite", project: "shop", clients: 2, started_at: TS - 5 * 60_000 }),
    listener(9000, "ssh", { forward: { kind: "ssh", target_port: 80 }, clients: 0 }),
    listener(5173, "node", { framework: "Vite", leftover: true, clients: 0 }), listener(5432, "postgres", { service: "postgresql" })
  ];
  const { enter, here, key, draw, move, find, options } = await open(conns, withDocker);
  await enter();
  assert.equal(options().length, new Set(options().map(label)).size + 2, "only the three fishermen say the same");
  assert.ok(options().map(label).includes("port 3000 Vite, 5 min old · Connected · 2, shop, TCP LISTEN, node pid 3000, 127.0.0.1:3000"));
  for (let i = 0; i < options().length; i++) {
    const lines = tooltip(await draw());
    assert.equal(lines.join(", ").replace(/ +/g, " "), here());
    await key("ArrowRight");
  }

  // The mouse finds the same words.
  await key("Escape");
  await move(...find("lighthouse"));
  assert.deepEqual(tooltip(await draw()), ["beacon on rocky isle", "beam sweeps the harbour"]);
});

test("Enter and Space do what a click does", async () => {
  const log = [];
  const conns = [listener(3000, "node"), listener(3001, "node"), listener(5432, "postgres")];
  const harbour = await open(conns, { onSelect: (key) => log.push(key), onToggleJukebox: () => log.push("jukebox") });
  const { scene, click, find, goTo, key, update, draw, options } = harbour;
  scene.audio.prime = () => log.push("prime");
  scene.audio.playHorn = (volume) => log.push(`horn ${volume}`);
  for (const [words, place] of [
    ["port 3000", [96, 260]], ["princess", find("princess")], ["click to play music", find("jukebox")],
    ["postgres, 1 listening port", [400, 200]], ["whale", find("whale")],
    // A house stands behind these two.
    ["beacon on rocky isle", find("lighthouse")], ["feeds the pigeons", find("oldman")]
  ]) {
    log.length = 0;
    await click(...place);
    const clicked = log.splice(0);
    assert.equal(clicked[0], "prime");
    for (const press of ["Enter", " "]) {
      await goTo(words);
      assert.equal(await key(press), true, "the page does not scroll");
      assert.deepEqual(log.splice(0), clicked, `${words} with "${press}"`);
    }
  }

  await update({ selectedKey: scene.connKey(conns[1]) });
  await draw();
  assert.deepEqual(options().filter((option) => option.getAttribute("aria-selected") === "true").map(label).map(portOf), [3001]);
  assert.ok(options().every((option) => option.getAttribute("aria-selected")), "each says whether it is chosen");
});

test("a screen reader can press what it has found", async () => {
  const chosen = [];
  const { scene, named, settle } = await open([listener(3000, "node")], { onSelect: (key) => chosen.push(key) });
  named("port 3000").click();
  await settle();
  assert.deepEqual(chosen, [scene.connKey(listener(3000, "node"))]);
});

test("a press by a screen reader finds a walker where he is now", async () => {
  const chosen = [];
  const { click, named, draw, settle, find, takeCalls } = await open(town(12), { onSelect: (key) => chosen.push(key) });
  // The whale leaves early on. After that nothing comes or goes, while he passes several houses.
  for (let i = 0; i < 15; i++) {
    await draw(100);
    takeCalls("scenery");
  }
  await click(...find("mailman"));
  named("delivering mail").click();
  await settle();
  assert.equal(chosen.length, 2);
  assert.equal(chosen[1], chosen[0]);
});

test("nothing is said while nothing happens", async () => {
  const conns = town(40).map((conn) => ({ ...conn, started_at: TS - 90_000 }));
  const { enter, key, here, scan, document, options } = await open(conns);
  await enter();
  for (let i = 0; i < 6; i++) await key("ArrowRight");
  const [before, element] = [here(), document.activeElement];
  const chosen = conns.findIndex(({ port }) => port === portOf(before));
  const others = () => options().filter((option) => option !== element).map(label);
  const with2 = conns.map((conn, i) => i === chosen ? { ...conn, clients: 2 } : { ...conn });
  await scan(with2);
  const busy = here();
  assert.match(busy, /1 min old · Connected · 2/);
  for (let second = 2; second <= 60; second++) {
    await scan(with2.map((conn, i) => ({ ...conn, ...(i === chosen && { clients: 2 + second % 3 }) })), second);
    assert.equal(here(), busy, `after ${second} seconds`);
    assert.equal(document.activeElement, element);
  }
  assert.ok(others().every((words) => !words.startsWith("port") || words.includes("2 min old")), "all others tell their age");

  await scan(conns.map((conn, i) => i === chosen ? { ...conn, clients: 0 } : conn), 61);
  assert.match(here(), /2 min old · Idle/, "its last client has gone");
  assert.equal(document.activeElement, element);
});

test("a container tells when it has been restarted, but not how it ages", async () => {
  const { goTo, here, update, draw } = await open([], withDocker);
  const words = async (status) => {
    await update({ docker: { containers: [{ ...container, status }], images: [] } });
    await draw();
    return here();
  };
  await goTo("nginx:1");
  const said = here();
  assert.match(said, /Up 2 hours/);
  for (const status of ["Up 3 hours", "Up 47 hours", "Up 2 days", "Up 13 days", "Up 2 weeks"]) assert.equal(await words(status), said);
  const again = await words("Up Less than a second");
  assert.match(again, /Up Less than a second/, "it has a new process");
  for (const status of ["Up 1 second", "Up 59 seconds", "Up About a minute", "Up 2 minutes"]) assert.equal(await words(status), again);
  assert.match(await words("Up 3 seconds"), /Up 3 seconds/, "and once more");
  assert.match(await words("Up 9 seconds (unhealthy)"), /Up 9 seconds \(unhealthy\)/);
});

test("the keyboard outlives the vessel it was on", async () => {
  const conns = town(40);
  const { scene, enter, key, here, goTo, scan, document } = await open(conns);
  const order = inOrder(scene, conns);
  await enter();

  // A server that restarts has a new process at the same address.
  const [first, second, third] = order;
  await scan(conns.map((conn) => conn.port === first ? { ...conn, pid: 77_777 } : conn));
  assert.match(here(), new RegExp(`^port ${first}\\b.*pid 77777`));

  await scan(conns.filter(({ port }) => port !== first));
  assert.equal(portOf(here()), second, "the next one takes over");
  await key("ArrowRight");
  assert.equal(portOf(here()), third);

  await goTo(`port ${order[39]}`);
  await scan(conns.filter(({ port }) => port !== order[39]));
  assert.equal(portOf(here()), order[38], "or the one before the last");

  for (let count = 39; count >= 0; count--) {
    const left = conns.slice(0, count);
    if (count % 3) await key("ArrowLeft");
    await scan(left);
    assert.notEqual(document.activeElement, document.body, `with ${count} listeners`);
    assert.ok(here(), `with ${count} listeners`);
  }
  assert.doesNotMatch(here(), /^port/);
  await scan(conns);
  await key("Home");
  assert.equal(portOf(here()), inOrder(scene, conns)[0]);
});

test("the keyboard comes back to the next vessel when the one it was on left meanwhile", async () => {
  const conns = town(12);
  const { scene, enter, here, scan, draw, document, leavePage, returnToPage, options } = await open(conns);
  const [first, second] = inOrder(scene, conns);
  await enter();
  const before = document.activeElement;
  leavePage();
  await scan(conns.filter(({ port }) => port !== first));
  assert.ok(document.body.contains(before), "it stays for as long as the editor has the keyboard");
  returnToPage();
  before.focus();
  await draw();
  assert.equal(portOf(here()), second);
  assert.ok(!options().includes(before));

  // Nobody waits for one that did not have the keyboard.
  await scan(conns);
  assert.equal(options().filter((option) => portOf(label(option)) === first).length, 1);
});

test("what swims off keeps the keyboard until a key is pressed", async () => {
  const { goTo, here, key, draw, options } = await open([]);
  await goTo("whale");
  await draw(300);
  assert.match(here(), /whale/);
  assert.ok(!tooltip(await draw()).includes("a passing whale"), "but the picture shows no words where nothing is");
  await key("ArrowLeft");
  await draw();
  assert.ok(here() && !here().includes("whale"));
  assert.ok(!options().some((option) => label(option).includes("whale")));
});

test("an empty harbour can be explored as well", async () => {
  const { enter, here, withRole, close } = await open([]);
  assert.deepEqual(withRole("group").map(label), ["Scenery"]);
  await enter();
  assert.ok(here());
  assert.equal(await close(), 0);
});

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

test("the picture is the same as before once the keyboard has left it", async () => {
  const { scene, enter, key, frame, update, settle, document, inspector } = await open(town(12));
  await update({ sceneSettings: { ...scene.defaultSceneSettings(), paused: true } });
  const quiet = frame();
  await settle();
  assert.equal(frame(), quiet);
  await enter();
  const reached = frame();
  assert.ok(reached.startsWith(quiet) && reached !== quiet, "words come on top, and nothing else changes");
  assert.equal(await key("Escape"), true);
  assert.equal(document.activeElement, inspector, "the inspector has the keyboard");
  assert.equal(frame(), quiet);
});

test("words belong to the keyboard until the mouse finds others", async () => {
  const { scene, goTo, key, move, find, draw, update, here } = await open([listener(3000, "node"), listener(5432, "postgres")]);
  await update({ sceneSettings: { ...scene.defaultSceneSettings(), paused: true } });
  await move(...find("lighthouse"));
  await goTo("port 3000");
  assert.equal(portOf(tooltip(await draw())[0]), 3000, "the mouse has not moved since");
  await move(320, 30);
  assert.equal(portOf(tooltip(await draw())[0]), 3000, "there is nothing in the sky");
  await move(...find("lighthouse"));
  assert.equal(tooltip(await draw())[0], "beacon on rocky isle");
  await key("ArrowRight");
  assert.equal(portOf(tooltip(await draw())[0]), portOf(here()));
});

test("a sight that the keyboard finds is a discovery", async () => {
  const { goTo, draw, discoveries } = await open([listener(3000, "node")]);
  await goTo("port 3000");
  await draw();
  assert.deepEqual(await discoveries(), []);
  await goTo("the lamp");
  await draw();
  assert.deepEqual(await discoveries(), ["keeper"]);
});

test("Tab leads to the listener that was chosen elsewhere", async () => {
  const conns = town(12);
  const { scene, enter, here, key, update, draw, options, inspector } = await open(conns);
  const stop = () => portOf(label(options().find((option) => option.getAttribute("tabindex") === "0")));
  await enter();
  await key("ArrowRight");
  const second = portOf(here());
  inspector.focus();
  await draw();
  assert.equal(stop(), second, "back to where the keyboard was");
  const other = conns.find(({ port }) => port !== second);
  await update({ selectedKey: scene.connKey(other) });
  await draw();
  assert.equal(stop(), other.port);
});

test("other keys are left to VS Code and to the harbour's own code", async () => {
  const { enter, key, here, frame } = await open(town(12));
  await enter();
  const before = here();
  for (const held of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    for (const press of ["ArrowRight", "Enter", "0", "End"]) assert.equal(await key(press, held), false);
  }
  for (const press of ["Tab", "x", "F1", "3"]) assert.equal(await key(press), false);
  assert.equal(here(), before);
  for (const press of ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]) {
    await key(press);
  }
  assert.match(frame(), /fillText\(CRT/);
});

test("the harbour is the main part of the page", (t) => {
  // React has something to say about layout, which markup does not have.
  t.mock.method(console, "error", () => {});
  const { App, createElement, renderToStaticMarkup } = loadWebview('export { App } from "./App";');
  const page = renderToStaticMarkup(createElement(App));
  assert.match(page, /<main\b[^>]*><div[^>]*><canvas aria-hidden="true"/);
  assert.equal(page.match(/<main\b/g).length, 1);
});

test("the help lists the keys", () => {
  const { HelpDialog, createElement, renderToStaticMarkup } = loadWebview('export { HelpDialog } from "./HelpDialog";');
  const help = renderToStaticMarkup(createElement(HelpDialog, { onClose() {} }));
  const keys = [...help.matchAll(/<kbd>(.*?)<\/kbd>/g)].map(([, key]) => key);
  for (const key of ["Tab", "Home", "End", "Enter", "Space", "Esc", "+", "-", "0", "Shift"]) assert.ok(keys.includes(key), key);
  assert.match(help, /arrow keys/);
});
