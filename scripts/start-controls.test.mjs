// What the page offers for a port without a server: over the picture, in the details of its berth and above the list.
import assert from "node:assert/strict";
import test from "node:test";
import { held, missing } from "./berths.mjs";
import { listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";
import { styles } from "./theme.mjs";
import { overSky, zoomButtons } from "./view-styles.mjs";
import { loadWebview } from "./webview.mjs";

const DEV = "npm: dev";
const web = (extra) => missing(3000, "Web app", extra);
const server = listenerAt(3000, { pid: 30, framework: "Vite" });
const up = (extra, is = "up") => ({ ...held(is, server), ...extra });

const BAR = ".berth-bar";
const DETAILS = ".selected-socket";

/** The page with its inspector. `tell` says what the host knows of the ports, and which servers there are. */
async function open(t, expected, rows = []) {
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true });
  const { all, say, posted, document } = page;
  const tell = (expected, rows = []) => say(
    { type: "snapshot", data: { ts: 1, scan_ms: 1, listening_only: true, conns: rows } }, { type: "expected", ports: expected }
  );
  await tell(expected, rows);
  const one = (selector) => all(selector)[0];
  const words = (selector) => textOf(one(selector) ?? { children: [] });
  const buttons = (selector) => all("button").filter((button) => one(selector)?.contains(button));
  return {
    ...page, tell, one, words, buttons,
    /** Opens the list for its details, or closes it for the bar over the picture. */
    async see(place) {
      const label = place === DETAILS ? "Expand sidebar" : "Collapse sidebar";
      if (all("button").some((button) => button.getAttribute("aria-label") === label)) await page.press(label);
    },
    /** Chooses an entry of the list, by the start of what it says. */
    async choose(start) {
      all("button").find((button) => button.getAttribute("aria-pressed") && textOf(button).startsWith(start)).click();
      await say();
    },
    /** What a place has for starting servers, and what each of them has the host do. Nothing if it is switched off. */
    async offers(selector) {
      const offers = [];
      for (const button of buttons(selector).filter((button) => /start|task/i.test(textOf(button)))) {
        posted.length = 0;
        button.click();
        await say();
        offers.push([textOf(button), ...posted.map((message) => ({ ...message }))]);
      }
      return offers;
    },
    keyboard: () => document.activeElement === one(BAR) ? "bar" : document.activeElement === one(DETAILS) ? "details" : textOf(document.activeElement),
    /** What is read out without being asked for. */
    news: () => all("[role]").filter((element) => element.getAttribute("role") === "status").map(textOf).join()
  };
}

const START = [`Start ${DEV}`, { type: "start", port: 3000, starter: DEV }];
const CHOOSE = ["Start with…", { type: "chooseStart", port: 3000 }];
const TERMINAL = ["Show task terminal", { type: "showTerminal", port: 3000 }];

test("a chosen berth offers its start over the picture and in its details, by the name of what was picked", async (t) => {
  for (const [entry, words, ...offered] of [
    [web(), "Nothing listens", ["Start…", { type: "start", port: 3000 }]],
    [web({ starter: DEV }), "Nothing listens", START, CHOOSE],
    [web({ starter: DEV, start: { is: "coming" }, hasTerminal: true }), "npm: dev is on its way", [`Start ${DEV}`], CHOOSE, TERMINAL],
    [web({ starter: DEV, start: { is: "silent" }, hasTerminal: true }), "npm: dev was started, but nothing listens yet", START, CHOOSE, TERMINAL],
    [web({ starter: DEV, start: { is: "ended", by: DEV, code: 1 }, hasTerminal: true }), "npm: dev ended with exit code 1", START, CHOOSE, TERMINAL],
    [web({ starter: DEV, start: { is: "ended", by: "npm: api" } }), "npm: api ended", START, CHOOSE]
  ]) {
    const page = await open(t, [web(), missing(4000, "API")]);
    await page.see(BAR);
    assert.equal(page.one(BAR), undefined, "nothing is chosen");
    await page.see(DETAILS);
    await page.choose("3000");
    await page.tell([entry, missing(4000, "API")]);
    for (const place of [DETAILS, BAR]) {
      await page.see(place);
      assert.ok(page.words(place).includes(words), `${place}: ${page.words(place)}`);
      assert.deepEqual(await page.offers(place), offered, `${place}: ${words}`);
    }
    assert.match(page.words(BAR), /^3000 Web app/);
    const [start] = page.buttons(BAR);
    assert.equal(start.getAttribute("aria-disabled"), String(entry.start?.is === "coming"));
  }
});

test("the first time, the details say what can start a server", async (t) => {
  const page = await open(t, [web()]);
  await page.choose("3000");
  assert.match(page.words(DETAILS), /Nothing listens\. A VS Code task or a Compose service can start it\./);
  await page.tell([web({ starter: DEV })]);
  assert.doesNotMatch(page.words(DETAILS), /can start it/);
});

test("no start is offered while somebody listens or nobody knows, and a terminal is still in reach", async (t) => {
  for (const [entry, rows, words, ...offered] of [
    [{ port: 3000, label: "Web app" }, [], "Not known right now"],
    [{ port: 3000, label: "Web app", starter: DEV }, [], "Not known right now"],
    [up({ starter: DEV }), [server], "Listening"], [up({ starter: DEV }, "taken"), [server], "Taken by node"], [up({ starter: DEV }), [], "Listening"],
    [up({ starter: DEV, hasTerminal: true }), [server], "Listening · Idle", TERMINAL],
    [up({ starter: DEV, hasTerminal: true }), [{ ...server, clients: 2 }], "Listening · 2 clients", TERMINAL],
    [up({ starter: DEV, hasTerminal: true }, "taken"), [server], "Taken by node", TERMINAL],
    [up({ starter: DEV, hasTerminal: true }, "unclear"), [server], "node listens", TERMINAL]
  ]) {
    const page = await open(t, [entry], rows);
    await page.choose("3000");
    assert.deepEqual(await page.offers(DETAILS), offered, words);
    await page.see(BAR);
    assert.deepEqual(await page.offers(BAR), offered, words);
    assert.equal(page.one(BAR) !== undefined, offered.length > 0, `${words}: there is no bar without a control`);
    if (!offered.length) continue;
    assert.ok(page.words(BAR).endsWith(`Web app ${words}${TERMINAL[0]}`), page.words(BAR));
    assert.equal(page.all("svg").some((sign) => page.one(BAR).contains(sign)), entry.now.is !== "unclear", "a sign says no more than the words");
  }
  // Another protocol at the same port has nothing to do with it.
  const datagrams = listenerAt(3000, { proto: "UDP", process: "dns" });
  const page = await open(t, [web({ starter: DEV, hasTerminal: true })], [datagrams]);
  await page.choose("3000dns");
  assert.deepEqual(await page.offers(DETAILS), []);
  await page.see(BAR);
  assert.equal(page.one(BAR), undefined);
  await page.see(DETAILS);
  await page.say({ type: "error", message: "no scanner" }, { type: "expected", ports: [{ port: 3000, label: "Web app", starter: DEV }] });
  assert.doesNotMatch(page.all("button").map(textOf).join(), /Start/);
});

test("two folders that expect one port each have their own start, and it says whose", async (t) => {
  const both = [web({ folder: "blog", starter: DEV }), missing(3000, "", { folder: "shop" })];
  const page = await open(t, both);
  const offered = [
    [`Start ${DEV}`, { type: "start", port: 3000, folder: "blog", starter: DEV }], ["Start with…", { type: "chooseStart", port: 3000, folder: "blog" }],
    ["Start…", { type: "start", port: 3000, folder: "shop" }]
  ];
  for (const start of ["3000Web app · blog", "3000shop"]) {
    await page.see(DETAILS);
    await page.choose(start);
    await page.see(BAR);
    assert.match(page.words(BAR), /Web app · blog.*Nothing listens.*Start npm: dev.*shop.*Nothing listens.*Start…/);
    await page.see(DETAILS);
    assert.match(page.words(DETAILS), /Web app · blog: Nothing listens\..*Start npm: dev.*shop: Nothing listens\..*Start…/);
    for (const place of [BAR, DETAILS]) {
      await page.see(place);
      assert.deepEqual(await page.offers(place), offered, place);
    }
  }
  // One of them can stand for the whole window.
  await page.tell([both[0], missing(3000)]);
  await page.choose("3000Web app · blog");
  assert.match(page.words(DETAILS), /Web app · blog: Nothing listens\..*Start npm: dev.*Start with…Nothing listens\..*Start…/);
  await page.tell(both);
  // Whoever goes through the controls without seeing them hears whose each is.
  for (const place of [BAR, DETAILS]) {
    await page.see(place);
    const owners = page.all("[role]").filter((group) => page.one(place).contains(group) && group.getAttribute("role") === "group");
    const names = owners.filter((group) => group !== page.one(place)).map((group) => group.getAttribute("aria-label"));
    assert.deepEqual(names, ["blog", "shop"]);
  }
  // The server of one of them has come, and what the other one has started has ended.
  await page.tell([up({ folder: "blog", starter: DEV, hasTerminal: true }), up({ folder: "shop", starter: DEV, hasTerminal: true }, "taken")], [server]);
  for (const place of [DETAILS, BAR]) {
    await page.see(place);
    assert.deepEqual(await page.offers(place), ["blog", "shop"].map((folder) => ["Show task terminal", { type: "showTerminal", port: 3000, folder }]), place);
  }
});

test("the list offers to start all that is missing", async (t) => {
  const offers = async (...expected) => {
    const page = await open(t, expected, expected.some(({ now }) => now?.is === "up") ? [server] : []);
    const button = page.all("button").find((button) => textOf(button) === "Start missing…");
    if (!button) return undefined;
    page.posted.length = 0;
    button.click();
    return page.posted.map((message) => ({ ...message }));
  };
  assert.deepEqual(await offers(up(), missing(4000)), [{ type: "startMissing" }]);
  assert.deepEqual(await offers(web({ starter: DEV, start: { is: "coming" } }), missing(4000)), [{ type: "startMissing" }]);
  assert.deepEqual(await offers(web({ starter: DEV, start: { is: "coming" } })), [], "that is on its way already");
  assert.equal(await offers(up()), undefined);
  assert.equal(await offers({ port: 3000, label: "" }), undefined);
  assert.equal(await offers(), undefined);
});

test("the keyboard stays with a start until its server has come, and then with the port", async (t) => {
  for (const [place, name] of [[BAR, "bar"], [DETAILS, "details"]]) {
    const page = await open(t, [web()]);
    await page.choose("3000");
    await page.see(place);
    page.buttons(place).find((button) => textOf(button) === "Start…").focus();
    for (const [starter, start] of [[undefined], [DEV, "coming"], [DEV, "silent"], [DEV], [DEV, "coming"]]) {
      await page.tell([web({ starter, ...(start && { start: { is: start }, hasTerminal: true }) })]);
      assert.equal(page.keyboard(), starter ? `Start ${starter}` : "Start…", `${name}, ${start}`);
    }
    await page.tell([up({ starter: DEV, hasTerminal: true })], [server]);
    assert.equal(page.keyboard(), name);
  }
  const page = await open(t, [web()]);
  page.all("button").find((button) => textOf(button) === "Start missing…").focus();
  await page.tell([web({ starter: DEV, start: { is: "coming" } })]);
  assert.equal(page.keyboard(), "Start missing…");
});

test("the bar over the picture takes the keyboard from none but its own controls", async (t) => {
  const page = await open(t, [web({ starter: DEV, hasTerminal: true })]);
  await page.choose("3000");
  const where = () => page.document.activeElement.getAttribute("aria-label") ?? page.keyboard();
  await page.press("Collapse sidebar");
  assert.equal(where(), "Expand sidebar");
  await page.press("Expand sidebar");
  assert.equal(where(), "Ports");
  await page.see(BAR);
  // Once the bar is gone, the first of all others follows.
  page.buttons(BAR).at(-1).focus();
  await page.tell([web({ starter: DEV })]);
  assert.equal(where(), "Berth of port 3000");
  page.buttons(BAR)[0].focus();
  await page.tell([up({ starter: DEV })], [server]);
  assert.equal(where(), "Expand sidebar");
});

test("a chosen berth has its bar on another tab and its details on Ports, and Escape leads from the picture to either", async (t) => {
  const page = await open(t, [web()]);
  await page.choose("3000");
  const offers = () => page.document.querySelector("[data-own-anchor]")?.getAttribute("aria-label");
  for (const tab of ["Docker", "Log", "Settings", "About", "Ports"]) {
    await page.press(tab);
    const [visible, name] = tab === "Ports" ? [DETAILS, "Port 3000"] : [BAR, "Berth of port 3000"];
    assert.deepEqual([DETAILS, BAR].filter((place) => page.one(place)), [visible], tab);
    assert.ok(page.buttons(visible).some((button) => textOf(button) === "Start…"), tab);
    assert.equal(offers(), name, tab);
  }
  // What is wrong stands out in it, and whose the port is does not.
  await page.see(BAR);
  assert.deepEqual(page.all(".dim").filter((part) => page.one(BAR).contains(part)).map(textOf), ["Web app"]);
  await page.tell([up()], [server]);
  assert.equal(offers(), undefined, "there is nothing to press for a server that is up");
});

test("what becomes of a start is read out once, wherever the keyboard is", async (t) => {
  const page = await open(t, [web({ starter: DEV, start: { is: "coming" } }), missing(4000, "API")]);
  assert.equal(page.news(), "", "a page that has only just opened has no news");
  const api = "compose: api";
  for (const [expected, rows, news] of [
    [[web({ starter: DEV, start: { is: "silent" } }), missing(4000, "API")], [], "Port 3000: npm: dev was started, but nothing listens yet"],
    [[web({ starter: DEV, start: { is: "silent" } }), missing(4000, "API", { starter: api, start: { is: "coming" } })], [], "Port 4000: compose: api is on its way"],
    [[up({ starter: DEV }), missing(4000, "API", { starter: api, start: { is: "ended", by: api, code: 2 } })], [server],
      "Port 3000: Listening. Port 4000: compose: api ended with exit code 2"],
    // Nothing new, or nothing that anybody has started.
    [[up({ starter: DEV }), missing(4000, "API", { starter: api, start: { is: "ended", by: api, code: 2 } })], [server],
      "Port 3000: Listening. Port 4000: compose: api ended with exit code 2"],
    [[web({ starter: DEV }), missing(4000, "API", { starter: api, start: { is: "ended", by: api, code: 2 } })], [],
      "Port 3000: Listening. Port 4000: compose: api ended with exit code 2"],
    [[web({ starter: DEV, start: { is: "coming" }, folder: "blog" }), missing(4000, "API", { starter: api, start: { is: "coming" } })], [],
      "Port 4000: compose: api is on its way"],
    [[up({ starter: DEV, folder: "blog" }, "taken"), missing(4000, "API", { starter: api, start: { is: "coming" } })], [server],
      "Port 3000 of blog: Taken by node"],
    // Somebody has called it off, and then thinks better of it.
    [[up({ starter: DEV, folder: "blog" }, "taken"), missing(4000, "API", { starter: api })], [server], "Port 4000: Nothing listens"],
    [[up({ starter: DEV, folder: "blog" }, "taken"), missing(4000, "API", { starter: api, start: { is: "coming" } })], [server],
      "Port 4000: compose: api is on its way"],
    [[{ port: 3000, label: "Web app", starter: DEV, folder: "blog" }, { port: 4000, label: "API", starter: api }], [],
      "Port 4000: compose: api is on its way"]
  ]) {
    await page.tell(expected, rows);
    assert.equal(page.news(), news);
  }
});

test("what has been read out is not repeated when the ports are known again", async (t) => {
  const nobodyKnows = [{ port: 3000, label: "Web app", starter: DEV }, { port: 4000, label: "API", starter: DEV }];
  const ended = web({ starter: DEV, start: { is: "ended", by: DEV, code: 1 } });
  const api = (is) => missing(4000, "API", { starter: DEV, start: { is } });
  const page = await open(t, nobodyKnows);
  await page.tell([ended, api("coming")]);
  assert.equal(page.news(), "", "that was before the page opened");
  await page.tell([web({ starter: DEV, start: { is: "coming" } }), api("coming")]);
  await page.tell([ended, api("coming")]);
  assert.equal(page.news(), "Port 3000: npm: dev ended with exit code 1");
  await page.tell(nobodyKnows);
  await page.tell([ended, api("silent")]);
  assert.equal(page.news(), "Port 4000: npm: dev was started, but nothing listens yet");
});

test("the list tells what becomes of a start by a word beside its sign, never by a colour alone", () => {
  const { ExpectedList, buttons, find, text } = loadWebview('export { ExpectedList } from "./inspector/ExpectedList";');
  const starts = [{ is: "coming" }, { is: "silent" }, { is: "ended", by: DEV, code: 1 }];
  const expected = starts.map((start) => web({ starter: DEV, start }));
  const rows = buttons(ExpectedList({ expected, conns: [], selectedKey: null, onSelect() {} }));
  const words = ["Starting", "Late", "Missing"];
  const messages = ["is on its way", "was started, but nothing listens yet", "ended with exit code 1"];
  assert.deepEqual(rows.map(text), messages.map((message, i) => `3000Web app${words[i]}${DEV} ${message}`));
  for (const [i, row] of rows.entries()) {
    assert.equal(find(row, "svg").length, 1);
    assert.deepEqual(find(row, "span").filter(({ props }) => props.className === "state").map(text), [words[i]]);
  }
});

test("the help says how to start a server, and what the boat in its berth means", () => {
  const { HelpDialog, createElement, text } = loadWebview('export { HelpDialog } from "./HelpDialog";');
  const help = text(createElement(HelpDialog, { onClose() {} }));
  assert.match(help, /Pilot boat A server is on its way/);
  assert.match(help, /LATE/);
  assert.match(help, /VS Code task or a Compose service/);
  assert.match(help, /Start missing…/);
});

const css = styles("window.css");

test("however low or narrow the picture is, the bar and the zoom buttons do not lie on one another", () => {
  for (const width of [142, 172, 240, 241, 300, 422, 423, 450, 451, 700, 1280]) {
    for (const height of [80, 150, 300, 301, 400, 600, 900, 1300]) {
      const [buttons, sky] = [zoomButtons([width, height]), overSky(width)];
      assert.ok(sky.right <= buttons.left || sky.top >= buttons.bottom, `${width} × ${height}`);
      assert.ok(buttons.left >= 0 && buttons.bottom <= height, `the buttons are in a picture of ${width} × ${height}`);
    }
  }
  // From four pixels inside the picture down to four above its lower edge
  assert.match(css, /\.over-sky \{ position: absolute; inset: 4px; display: flex; flex-direction: column;/);
  assert.match(css, /\.berth-bar \{[^}]*min-height: 0;[^}]*overflow-y: auto;/, "what is too long for the picture scrolls in it");
});

test("where the sidebar leaves no room for the picture, no control is hidden below it", () => {
  assert.match(css, /main \{ container-type: size; \}/);
  // Not "display", which the zoom buttons set for themselves
  assert.match(css, /@container \(max-height: 48px\) \{\s*\.berth-bar, \.zoom-controls \{ visibility: hidden; \}/);
  assert.match(css, /@container \(max-height: 0\) \{\s*\.sights \{ visibility: hidden; \}/, "no key stops in a picture that has given way to the list");
});
