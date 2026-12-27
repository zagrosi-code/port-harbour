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

  test(`${name} has the hook of a "j" below the letter before it, and no hole between them`, () => {
    const { kern } = tablesOf(build(font)), glyphs = [...letters.keys()].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    // A browser drops a table whose head is wrong, and says nothing: one of pairs, along the line, and how to search in it
    const n = kern.readUInt16BE(10), power = 2 ** Math.floor(Math.log2(n));
    assert.deepEqual(Array.from({ length: 9 }, (_, i) => kern.readUInt16BE(2 * i)),
      [0, 1, 0, kern.length - 4, 1, n, power * 6, Math.log2(power), (n - power) * 6]);
    const moves = new Map(Array.from({ length: n }, (_, i) => {
      const [before, letter] = [18, 20].map((at) => glyphs[kern.readUInt16BE(at + 6 * i) - 1]);
      return [before + letter, kern.readInt16BE(22 + 6 * i) / 64];
    }));
    const right = letters.get("j"), stem = right.rows[0].indexOf("#");
    assert.ok(stem > 0);
    for (const before of "oDbn./-1") assert.equal(moves.get(`${before}j`), -stem, `${before}j`);
    for (const [pair, move] of moves) {
      const left = letters.get(pair[0]), start = left.rows[0].length + 1 + move;
      for (const [y, row] of right.rows.entries()) for (const [x, cell] of [...row].entries()) {
        const near = [-1, 0, 1].map((down) => left.rows[right.top + y + down - left.top]?.slice(Math.max(0, start + x - 1), start + x + 2) ?? "");
        assert.ok(cell !== "#" || !near.join("").includes("#"), `${pair} is not in one piece`);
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
