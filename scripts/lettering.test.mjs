// The two typefaces of the page: what is drawn for them in webview-ui/fonts, and the files that are made from it.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { COMPOSED, FONTS, build, readLetters } from "../webview-ui/fonts/build.mjs";
import { readGlyphs } from "../webview-ui/src/harbor/glyphs.ts";

const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCodePoint(0x20 + i));
/** Signs that look the same on purpose. A figure and a letter are told apart by what stands around them. */
const TWINS = [" \u00a0", "ÐĐ", "0O", "`‘"];
const HANGING = "ĄąĘęĮįŲųÇçŞşŢţ", WITH_COMMA = "ȘșȚțĢĶķĻļŅņŖŗ", WITH_STROKE = "ďťľĽ";

/** The tables of a WOFF file. How tightly they are packed differs between versions of zlib. */
function tablesOf(woff) {
  return Object.fromEntries(Array.from({ length: woff.readUInt16BE(12) }, (_, i) => {
    const entry = 44 + 20 * i, [start, packed, size] = [4, 8, 12].map((at) => woff.readUInt32BE(entry + at));
    const data = woff.subarray(start, start + packed);
    return [woff.toString("ascii", entry, entry + 4), packed < size ? inflateSync(data) : data];
  }));
}

for (const font of FONTS) {
  const name = font.name + (font.bold ? " Bold" : ""), letters = readLetters(font);
  const rowsAbove = (letter) => letters.get(letter).rows.length - letters.get({ i: "ı", j: "ȷ" }[letter.normalize("NFD")[0]] ?? letter.normalize("NFD")[0]).rows.length;

  test(`${name} has every letter of most European languages, each with a look of its own`, () => {
    const seen = new Map();
    for (const letter of [...ASCII, ...COMPOSED]) assert.ok(letter === " " || letters.get(letter)?.rows.join("").includes("#"), letter);
    for (const [letter, { top, rows }] of letters) {
      const look = [top, ...rows.map((row) => row.replace(/\.+$/, ""))].join("/"), other = seen.get(look);
      assert.ok(!other || TWINS.some((pair) => pair.includes(letter) && pair.includes(other)), `${letter} looks like ${other}`);
      seen.set(look, letter);
    }
  });

  test(`${name} leaves its line nowhere`, () => {
    for (const [letter, { top, rows }] of letters) {
      assert.ok(rows.every((row) => /^[.#]+$/.test(row) && row.length === rows[0].length), `${letter} has rows of one width`);
      assert.ok(top >= font.line - font.ascent - 2 && top + rows.length <= font.line + font.descent + 2, `${letter} stays between the lines`);
    }
  });

  test(`${name} keeps marks and letters apart, but for those that hang on their letter`, () => {
    for (const letter of COMPOSED.filter((letter) => letter.normalize("NFD").length === 2 && !WITH_STROKE.includes(letter))) {
      const { rows } = letters.get(letter), extra = rowsAbove(letter);
      if (HANGING.includes(letter)) {
        const [end, mark] = rows.slice(-extra - 1);
        assert.ok([...mark].some((cell, x) => cell === "#" && end.slice(Math.max(0, x - 1), x + 2).includes("#")), `${letter} is in one piece`);
      } else {
        const between = rows.at(WITH_COMMA.includes(letter) ? -extra : extra - 1);
        assert.equal(between.includes("#"), "ÅŮ".includes(letter), `${letter} has a row of air`);
      }
    }
  });

  test(`${name} is packed as it is drawn`, () => {
    const file = new URL(`../webview-ui/src/fonts/${font.file}${font.bold ? "-bold" : ""}.woff`, import.meta.url);
    assert.deepEqual(tablesOf(fs.readFileSync(file)), tablesOf(build(font)), "run node webview-ui/fonts/build.mjs");
  });
}

test("the drawings are read alike with the line ends of every system", () => {
  assert.deepEqual(readGlyphs("a 3 .# ##\r\nbold b 0 #\r\n", true), readGlyphs("a 3 .# ##\nbold b 0 #\n", true));
});
