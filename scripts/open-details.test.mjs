// The details of an expected port stay open when the window goes from several folders to one, which then has no name.
import assert from "node:assert/strict";
import test from "node:test";
import { listenerAt } from "./extension-host.mjs";
import { openPage, textOf } from "./page.mjs";

const shop = listenerAt(3000, { pid: 30, framework: "Vite", project: "shop", project_root: "/srv/shop" });
const up = { is: "up", by: { program: "Vite", project: "shop" }, row: (({ proto, ipv6, local, remote, pid, process, user }) =>
  ({ proto, ipv6, local, remote, pid, process, user }))(shop) };
const missing = { is: "missing" };

/** The page in a window with two folders, both of which expect port 3000. */
async function open(t, rows, now) {
  const page = await openPage(t, { hasSeenTutorial: true, sidebarOpen: true });
  const one = (selector) => page.all(selector)[0];
  const words = (selector) => textOf(one(selector) ?? { children: [] });
  const tell = (...ports) => page.say(
    { type: "snapshot", data: { ts: 1, scan_ms: 1, listening_only: true, conns: rows } }, { type: "expected", ports }
  );
  const [web, blog] = [{ port: 3000, label: "Web", folder: "shop", now }, { port: 3000, label: "Blog", folder: "blog", now: missing }];
  await tell(web, blog, { port: 30000, label: "Docs", folder: "shop", now: missing });
  return {
    ...page, tell, details: () => words(".selected-socket"), bar: () => words(".berth-bar"),
    hasKeyboard: () => page.document.activeElement === one(".selected-socket")
  };
}

for (const [what, rows, now, before, after] of [
  ["an empty berth", [], missing, /^3000Web · shopMissing.*Nothing listens/, /^3000WebMissingNothing listens/],
  ["a server", [shop], up, /^3000Web · Vite · shopIdle.*expectedWeb · shop.*pid30/, /^3000Web · Vite · shopIdle.*expectedWebreach.*pid30/]
]) {
  test(`the details of ${what} stay open and keep the keyboard`, async (t) => {
    const page = await open(t, rows, now);
    await page.press(now === up ? "3000Web · Vite · shopIdleLocalhost" : "3000Web · shopMissingNothing listens");
    assert.match(page.details(), before);
    assert.equal(page.hasKeyboard(), true);

    await page.tell({ port: 3000, label: "Web", now }, { port: 30000, label: "Docs", now: missing });
    assert.match(page.details(), after);
    assert.equal(page.hasKeyboard(), true);
    if (now === missing) {
      assert.equal(page.bar(), "");
      await page.press("Collapse sidebar");
      assert.match(page.bar(), /^3000 Web Nothing listens/);
      await page.press("Expand sidebar");
    }
    await page.press("Back to list");
    assert.match(textOf(page.document.activeElement), /^3000/, "and then it goes to the same port in one of the lists");
    assert.equal(page.details(), "");
  });
}

test("they close with the folder if no other one expects the port", async (t) => {
  const page = await open(t, [], missing);
  await page.press("3000Web · shopMissingNothing listens");
  await page.tell({ port: 30000, label: "Docs", now: missing }, { port: 300, label: "Mail", now: missing });
  assert.equal(page.details(), "");
  await page.press("Collapse sidebar");
  assert.equal(page.bar(), "");
});

test("of two folders that are left, the details are of none if theirs has gone", async (t) => {
  const page = await open(t, [], missing);
  await page.press("3000Web · shopMissingNothing listens");
  await page.tell({ port: 3000, label: "Blog", folder: "blog", now: missing }, { port: 3000, label: "Mail", folder: "mail", now: missing });
  assert.equal(page.details(), "");
});
