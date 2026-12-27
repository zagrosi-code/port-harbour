// The icon, the sign of the Activity Bar and the banner are painted by code. What is committed is what it paints, on every day.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { brandFiles } from "./brand.mjs";
import { PixelFile } from "./pixelFile.mjs";

/** The pixels of a PNG as PixelFile writes it, one piece of data with no line filtered, behind its signature and its head. */
function pixels(png) {
  const data = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  return [png.subarray(0, 33), inflateSync(Buffer.concat(data))];
}

/** Paints as on this day of June. On every fifth day the keeper of the lighthouse has a parrot. */
function paintedOn(day) {
  const Real = globalThis.Date;
  globalThis.Date = class extends Real {
    constructor(...at) {
      super(...(at.length ? at : [2026, 5, day, 12]));
    }
  };
  try {
    return brandFiles();
  } finally {
    globalThis.Date = Real;
  }
}

test("brand.mjs paints the icon, the sign and the banner that are committed, on every day alike", () => {
  const [parrot, other] = [15, 16].map(paintedOn);
  assert.deepEqual(Object.keys(other).sort(), ["assets/harbour-activity.svg", "assets/icon.png", "docs/banner.png"]);
  for (const [file, content] of Object.entries(other)) {
    assert.deepEqual(parrot[file], content, `${file} changes with the day`);
    const committed = fs.readFileSync(file);
    const hint = `${file} is not what "node scripts/brand.mjs" writes`;
    if (file.endsWith(".png")) assert.deepEqual(pixels(committed), pixels(content), hint);
    else assert.equal(committed.toString().replaceAll("\r\n", "\n"), content, hint);
  }
});

test("a colour that is not written out in full is refused, not painted as another", () => {
  assert.throws(() => new PixelFile(1, 1, "#000"), /six or eight digits/);
});
