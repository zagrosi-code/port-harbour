import assert from "node:assert/strict";
import test from "node:test";
import { container, dockerWith, flush, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";
import { loadWebview } from "./webview.mjs";

const { serverKind, isDevelopmentServer } = loadWebview('export { serverKind, isDevelopmentServer } from "../../src/servers";');

/** A listener whose process the scanner may not see, such as one of root's. */
const hidden = (port, extra) => listener({ port, local: `*:${port}`, pid: null, process: "?", ...extra });

/** An open sidebar. `described` is what the palette says of every port. */
async function open(t, rows, options) {
  const host = openHost(options);
  t.after(host.deactivate);
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(...rows);
  await flush();
  return Object.assign(host, {
    async send(message) { view.webview.send(message); await flush(); },
    shown: () => view.messages.filter(({ type }) => type === "snapshot").at(-1).data.conns,
    async described() {
      await host.command("harbour.findPort");
      return host.picks.at(-1).items.map(({ label, description }) => `${label} ${description}`);
    }
  });
}

test("root's server keeps its name at a port that the user's own Docker lists but could not take", async (t) => {
  const engine = { pid: 900, process: "limactl", container_engine: "colima" };
  const docker = dockerWith([container({ ports: "0.0.0.0:80->80/tcp, 0.0.0.0:8080->80/tcp" })]);
  for (const [rows, expected] of [
    [[hidden(80), listener({ port: 8080, local: "*:8080", ...engine })], ["80 Network · Process unknown · Idle", "8080 Network · shop-web-1 · Container → 80 · Idle"]],
    // Root's own Docker shows none of its processes.
    [[hidden(80), hidden(8080)], ["80 Network · shop-web-1 · Container → 80 · Idle", "8080 Network · shop-web-1 · Container → 80 · Idle"]],
    // An engine at a port that this Docker does not list is another one.
    [[hidden(80), listenerAt(9000, engine)], ["80 Network · shop-web-1 · Container → 80 · Idle", "9000 Localhost · limactl (900) · Idle"]]
  ]) {
    const host = await open(t, rows, { settings: { docker: true }, docker });
    assert.deepEqual(await host.described(), expected);
  }
});

test("a mark stays with its socket when the process behind it is hidden", async (t) => {
  const socket = (inode) => ({ ...hidden(9000), inode });
  for (const [before, after, isKept] of [
    [socket(71), socket(71), true], [socket(71), socket(72), false],
    // The scanner of 0.3.0 does not tell the sockets apart.
    [hidden(9000), hidden(9000), true]
  ]) {
    const host = await open(t, [before]);
    await host.send({ ...before, type: "markForward", marked: true });
    assert.deepEqual(host.shown()[0].forward, { kind: "marked" });
    host.publish(after);
    assert.equal(host.shown()[0].marked, isKept || undefined, JSON.stringify([before.inode, after.inode]));
  }
});

test("a frame with a socket number that is none is dropped", async (t) => {
  const host = await open(t, [listener()]);
  for (const inode of ["71", -1, 1.5, null]) host.publish({ ...hidden(9000), inode });
  assert.deepEqual(host.shown().map(({ port }) => port), [3000]);
});

test("a frame that brings a mark is dropped, because only the harbour gives them", async (t) => {
  const host = await open(t, [listener()]);
  for (const mark of ["marked", "leftover", "watched"]) {
    host.publish(listener({ port: 4000, local: "127.0.0.1:4000", [mark]: true }));
    await flush();
    assert.deepEqual(host.shown().map(({ port }) => port), [3000], mark);
  }
});

test("a server of React Router is drawn and judged like those of other frameworks", () => {
  assert.equal(serverKind("React Router"), "frontend");
  assert.equal(isDevelopmentServer("React Router"), true);
});
