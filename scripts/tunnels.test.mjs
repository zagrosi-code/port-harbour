import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadModule } from "./expected.mjs";
import { flush, frame, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";

const { parseSnapshot } = await loadModule("src/listeners.ts");
const { localMapping, reachNote, reachOf } = await loadModule("src/reach.ts");

/** A row as the extension takes it from the scanner, or nothing if it refuses the frame. */
const taken = (extra) => parseSnapshot(JSON.stringify(frame(listener(extra))))?.conns[0];
const says = (row) => [reachOf(row), reachNote(row)];
const ASKING = "zrok opens it through a tunnel that asks for";
const UNKNOWN = "zrok opens it through a tunnel. Who gets in is not known.";

test("only a tunnel that lets anybody in opens a server to the internet", () => {
  for (const [opened_to, note] of [
    ["account", `${ASKING} an account.`],
    ["password", `${ASKING} a password.`],
    ["token", `${ASKING} a token.`],
    ["unknown", UNKNOWN],
    // Another scanner may know more, or less.
    ["constructor", UNKNOWN],
    [undefined, UNKNOWN]
  ]) assert.deepEqual(says(taken({ opened_by: "zrok", opened_to })), ["Network", note], opened_to);
  assert.deepEqual(says(taken({ internet: "zrok" })), ["Internet", "zrok opens it to the internet through a tunnel."]);
  // It comes like this for the sake of older extensions.
  assert.deepEqual(says(taken({ internet: "ngrok", opened_to: "password" })), ["Network", "ngrok opens it through a tunnel that asks for a password."]);
});

test("the note tells of the network too, if the address is open to it", () => {
  const others = "Others on the network can connect, unless a firewall keeps them out.";
  const open = { local: "*:3000", opened_by: "ssh", opened_to: "unknown" };
  assert.deepEqual(says(taken(open)), ["Network", `ssh opens it through a tunnel. Who gets in is not known. ${others}`]);
});

test("nobody is told to keep a database local while a tunnel leads to it", () => {
  const published = { port: 5432, isLocal: false };
  const advice = (extra) => localMapping(taken({ port: 8080, local: "*:8080", ...extra }), published);
  assert.equal(advice(), "127.0.0.1:8080:5432");
  assert.ok(!advice({ opened_by: "zrok", opened_to: "token" }));
  assert.ok(!advice({ local: "127.0.0.1:8080", opened_by: "zrok", opened_to: "token" }));
});

/** A window on the folder `shop`, a month after the computer was started. */
function open(t, rows, options) {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "tunnels-")));
  const [here, elsewhere] = ["shop", "old-shop"].map((name) => path.join(home, name));
  for (const folder of [here, elsewhere]) fs.mkdirSync(folder);
  const host = openHost({ folders: [here], home, uptime: 30 * 24 * 3600, ...options });
  t.after(() => { host.deactivate(); fs.rmSync(home, { recursive: true }); });
  host.now = Date.UTC(2026, 5, 16, 12);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  const sent = rows({ project_root: elsewhere, framework: "Vite", started_at: host.now - 24 * 3_600_000 });
  host.publish(...sent);
  return Object.assign(host, {
    again: () => host.publish(...sent),
    shown: () => view.messages.filter(({ type }) => type === "snapshot").at(-1).data.conns,
    async send(message) { view.webview.send(message); await flush(); }
  });
}

test("a server behind a tunnel is not left over, whoever gets in", async (t) => {
  const rows = (forgotten) => [
    listenerAt(3000, forgotten),
    ...["account", "password", "token", "unknown"].map((opened_to, i) =>
      listenerAt(4000 + i, { ...forgotten, pid: 400 + i, opened_by: "zrok", opened_to }))
  ];
  const host = open(t, rows);
  // It waits until the folders have been looked up. The next frame shows what it found.
  await host.command("harbour.tidyUp");
  host.again();
  assert.deepEqual(host.shown().filter(({ leftover }) => leftover).map(({ port }) => port), [3000]);
});

test("what keeps a tunnel open is not stopped, also where only a connection shows it", async (t) => {
  const tools = ["localtunnel", "bore", "zrok", "devtunnel", "tailscale", "ssh"];
  const connection = { state: "ESTABLISHED", remote: "192.0.2.7:443", clients: undefined };
  const rows = tools.map((tunnel, i) => listenerAt(50000 + i, { pid: 500 + i, process: tunnel, tunnel, ...connection }));
  const host = open(t, () => rows, { confirm: () => "Kill" });
  for (const row of host.shown()) await host.send({ ...row, type: "rowAction", action: "stop" });
  assert.deepEqual([host.shown().length, host.prompts, host.kills], [tools.length, [], []]);
});

test("only text tells which tunnel opens a server, and to whom", () => {
  for (const extra of [{ opened_by: 7 }, { opened_by: ["zrok"] }, { opened_by: "zrok", opened_to: {} }]) {
    assert.equal(taken(extra), undefined, JSON.stringify(extra));
  }
});
