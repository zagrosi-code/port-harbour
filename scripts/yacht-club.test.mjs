import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));

test("Yacht Club exposes mute and close even when the inspector is collapsed", () => {
  for (const id of ["harbour.toggleMute", "harbour.close"]) {
    assert.ok(manifest.contributes.commands.some(({ command }) => command === id), id);
  }
  assert.equal(manifest.version, "0.3.0");
});

test("two forwarded ports on one process keep distinct selectable yachts", async () => {
  const { outputFiles } = await build({
    entryPoints: ["webview-ui/src/harbor/boats.ts"], bundle: true, format: "esm", write: false
  });
  const { drawBoats } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
  const ports = [9000, 37700].map((port, clients) => ({
    process: "ssh", proto: "TCP", port, state: "LISTEN", pid: 9, local: "127.0.0.1:" + port,
    remote: "*:*", forward: { kind: "ssh", target_port: 8080 }, clients
  }));
  const canvas = new Proxy({}, { get: () => () => {} });
  const hits = drawBoats(canvas, [{ ports }], new Map(), null, 0, "day");
  assert.deepEqual(hits.map(hit => hit.conn.port).sort((a,b) => a-b), [9000, 37700]);
});
