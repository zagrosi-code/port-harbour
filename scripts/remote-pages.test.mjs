// Servers on another computer, whose pages open in a browser on this one.
import assert from "node:assert/strict";
import test from "node:test";
import { flush, listener, listenerAt, makeView, openHost } from "./extension-host.mjs";

/** Presses Open in browser for a row. Gives the messages, what they offer, and what was opened. */
async function press(row, options) {
  const host = openHost({ remoteName: "ssh-remote", ...options });
  const view = makeView();
  host.sidebar.provider.resolveWebviewView(view);
  host.publish(row);
  view.webview.send({ ...row, type: "rowAction", action: "open" });
  await flush();
  return { notices: host.notices, offers: host.offers, opened: host.executed.map(([command, uri]) => `${command} ${uri}`) };
}

test("a remote window says that it does not forward a network address, and opens it only for whoever still wants to", async () => {
  for (const [local, address] of [["192.0.2.4:3000", "192.0.2.4:3000"], ["[2001:db8::4]:3000", "[2001:db8::4]:3000"], ["127.0.0.2:3000", "127.0.0.2:3000"]]) {
    const row = listener({ local, ipv6: local.startsWith("[") });
    const { notices: [[kind, text], ...more], offers, opened } = await press(row);
    assert.deepEqual([kind, more, opened], ["info", [], []], address);
    assert.ok(text.includes(address) && text.includes("Ports view"), text);
    assert.deepEqual(offers, [["Open Anyway"]]);
    assert.deepEqual((await press(row, { answer: () => "Open Anyway" })).opened, [`vscode.open http://${address}`]);
  }
});

test("whatever a remote window forwards opens at once, and so does everything in a window of this computer", async () => {
  for (const row of [listenerAt(3000), listener({ local: "*:3000" }), listener({ local: "[::1]:3000", ipv6: true })]) {
    const { notices, opened } = await press(row);
    assert.deepEqual([notices, opened.length], [[], 1], row.local);
  }
  const { notices, opened } = await press(listener({ local: "192.0.2.4:3000" }), { remoteName: undefined });
  assert.deepEqual([notices, opened], [[], ["vscode.open http://192.0.2.4:3000"]]);
});
