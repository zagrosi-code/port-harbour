// Writes the web fonts of the harbour from its drawn letters: node webview-ui/fonts/build.mjs
// Every pixel of a letter becomes a square of the outline, so a whole multiple of the size below is sharp on every screen.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { readGlyphs } from "../src/harbor/glyphs.ts";

/** Units for each pixel of the drawing. */
const UNIT = 64;

export const FONTS = [
  // At 16px a pixel of the drawing is a pixel of the page.
  { file: "quay", name: "Quay", line: 10, ascent: 12, descent: 4, capital: 9, small: 7 },
  { file: "quay", name: "Quay", bold: true, line: 10, ascent: 12, descent: 4, capital: 9, small: 7 },
  // And this one at 12px
  { file: "quay-print", name: "Quay Print", line: 8, ascent: 9, descent: 3, capital: 8, small: 6 },
  { file: "quay-print", name: "Quay Print", bold: true, line: 8, ascent: 9, descent: 3, capital: 8, small: 6 }
];

/** The outlines around the filled pixels, clockwise, and the other way round about a hole. */
function trace(rows) {
  const filled = (x, y) => rows[y]?.[x] === "#";
  const edges = new Map();
  const add = (from, to) => edges.set(String(from), [...(edges.get(String(from)) ?? []), to]);
  for (const [y, row] of rows.entries()) {
    for (let x = 0; x < row.length; x++) {
      if (!filled(x, y)) continue;
      if (!filled(x, y - 1)) add([x, y], [x + 1, y]);
      if (!filled(x + 1, y)) add([x + 1, y], [x + 1, y + 1]);
      if (!filled(x, y + 1)) add([x + 1, y + 1], [x, y + 1]);
      if (!filled(x - 1, y)) add([x, y + 1], [x, y]);
    }
  }
  const outlines = [];
  while (edges.size) {
    const [start] = edges.keys();
    const points = [];
    let at = start.split(",").map(Number);
    do {
      const key = String(at), ways = edges.get(key), before = points.at(-1);
      // Where two pixels touch at a corner, the way to the right keeps to the same one.
      const turn = ways.findIndex(([x, y]) => before && (at[0] - before[0]) * (y - at[1]) - (at[1] - before[1]) * (x - at[0]) > 0);
      const [next] = ways.splice(Math.max(0, turn), 1);
      if (!ways.length) edges.delete(key);
      points.push(at);
      at = next;
    } while (String(at) !== start);
    outlines.push(points.filter(([x, y], i) => {
      const [[a, b], [c, d]] = [points.at(i - 1), points[(i + 1) % points.length]];
      return (x - a) * (d - y) !== (y - b) * (c - x);
    }));
  }
  return outlines;
}

const u16 = (...values) => { const b = Buffer.alloc(values.length * 2); values.forEach((v, i) => b.writeUInt16BE(v & 0xffff, i * 2)); return b; };
const u32 = (...values) => { const b = Buffer.alloc(values.length * 4); values.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4)); return b; };
const padded = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
const sumOf = (b) => { const p = padded(b); let sum = 0; for (let i = 0; i < p.length; i += 4) sum = (sum + p.readUInt32BE(i)) >>> 0; return sum; };

function outlineOf(rows, top, line) {
  const contours = trace(rows).map((points) => points.map(([x, y]) => [x * UNIT, (line - top - y) * UNIT]));
  const all = contours.flat();
  if (!all.length) return { data: Buffer.alloc(0), box: [0, 0, 0, 0], points: 0, contours: 0 };
  const [xs, ys] = [all.map(([x]) => x), all.map(([, y]) => y)];
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  let end = -1;
  const deltas = (values) => u16(...values.map((v, i) => v - (i ? values[i - 1] : 0)));
  const data = Buffer.concat([
    u16(contours.length, ...box, ...contours.map((c) => (end += c.length)), 0), Buffer.alloc(all.length, 1), deltas(xs), deltas(ys)
  ]);
  return { data: padded(data), box, points: all.length, contours: contours.length };
}

function characterMap(codes) {
  // One segment for each run of codes, and the last one that has to be there.
  const runs = [];
  for (const [i, code] of codes.entries()) {
    const run = runs.at(-1);
    if (run && code === run.to + 1) run.to = code; else runs.push({ from: code, to: code, first: i + 1 });
  }
  runs.push({ from: 0xffff, to: 0xffff, first: 0 });
  const n = runs.length, power = 2 ** Math.floor(Math.log2(n));
  const body = Buffer.concat([
    u16(n * 2, power * 2, Math.log2(power), (n - power) * 2), u16(...runs.map(({ to }) => to)), u16(0), u16(...runs.map(({ from }) => from)),
    u16(...runs.map(({ from, first }) => (from === 0xffff ? 1 : first - from))), u16(...runs.map(() => 0))
  ]);
  return Buffer.concat([u16(0, 1, 3, 1), u32(12), u16(4, body.length + 6, 0), body]);
}

/** The drawing of each mark that Unicode takes off a letter */
const MARKS = {
  "\u0300": "grave", "\u0301": "acute", "\u0302": "circumflex", "\u0303": "tilde", "\u0304": "macron", "\u0306": "breve", "\u0307": "dot",
  "\u0308": "diaeresis", "\u030a": "ring", "\u030b": "double-acute", "\u030c": "caron", "\u0326": "comma", "\u0327": "cedilla", "\u0328": "ogonek"
};
const BELOW = ["comma", "cedilla", "ogonek"];
/** Two letters that lose their dot to a mark */
const DOTLESS = { i: "ı", j: "ȷ" };

function withMark(letter, mark, name, isCapital) {
  // Every other mark keeps one row apart. Above a capital, the ring has no room for that.
  const gap = name === "cedilla" || name === "ogonek" || (name === "ring" && isCapital) ? 0 : 1;
  const room = letter.rows[0].length - mark.rows[0].length;
  // An ogonek hangs on the right end. All others stand in the middle, and an acute goes to the right if that lies between two pixels.
  const x = name === "ogonek" ? Math.max(0, room) : name === "acute" ? Math.ceil(room / 2) : Math.floor(room / 2);
  const shift = Math.max(0, -x), width = shift + Math.max(letter.rows[0].length, x + mark.rows[0].length);
  const placed = (rows, left) => rows.map((row) => (".".repeat(left) + row).padEnd(width, "."));
  const [body, air, accent] = [placed(letter.rows, shift), placed(Array(gap).fill(""), 0), placed(mark.rows, shift + x)];
  return BELOW.includes(name) ? { top: letter.top, rows: [...body, ...air, ...accent] }
    : { top: letter.top - gap - accent.length, rows: [...accent, ...air, ...body] };
}

/** A tall letter has a stroke beside it in place of a caron. */
function withStroke(letter, stroke) {
  const x = 2 + Math.max(...letter.rows.slice(0, stroke.rows.length).map((row) => row.lastIndexOf("#")));
  const width = Math.max(letter.rows[0].length, x + stroke.rows[0].length);
  const rows = letter.rows.map((row, y) => (stroke.rows[y] ? row.slice(0, x).padEnd(x, ".") + stroke.rows[y] : row).padEnd(width, "."));
  return { top: letter.top, rows };
}

/** A letter that Unicode puts together from another one and a mark */
function compose(letter, drawings) {
  const [base, mark] = letter.normalize("NFD");
  // Latvian has commas where Unicode says cedilla.
  const name = letter === "ģ" ? "turned-comma" : "ĢĶķĻļŅņŖŗ".includes(letter) ? "comma" : MARKS[mark];
  const [body, accent] = [drawings.get((!BELOW.includes(name) && DOTLESS[base]) || base), drawings.get(name)];
  if (!body || !accent) throw new Error(`${letter} needs a drawing.`);
  return "ďťľĽ".includes(letter) ? withStroke(body, drawings.get("comma")) : withMark(body, accent, name, base !== base.toLowerCase());
}

/** The letters with marks of most European languages: Latin-1, Latin Extended-A and those of Romanian */
export const COMPOSED = [[0xc0, 0xd6], [0xd8, 0xf6], [0xf8, 0x17f], [0x218, 0x21b]].flatMap(([first, last]) =>
  Array.from({ length: last - first + 1 }, (_, i) => String.fromCodePoint(first + i)));

/** Every letter of a font: those with a line of their own, and those that are put together */
export function readLetters({ file, bold }) {
  const drawings = readGlyphs(fs.readFileSync(new URL(`${file}.txt`, import.meta.url), "utf8"), bold);
  const space = { top: 0, rows: [".".repeat((file === "quay" ? 3 : 2) + (bold ? 1 : 0))] };
  const letters = new Map([[" ", space], ["\u00a0", space], ...[...drawings].filter(([name]) => name.length === 1)]);
  for (const letter of COMPOSED) if (!letters.has(letter)) letters.set(letter, compose(letter, drawings));
  return letters;
}

/** Whether two letters still have a pixel of air between them if the second one moves this far back */
function isApart(before, { top, rows }, back) {
  const start = before.rows[0].length + 1 - back;
  return rows.every((row, y) => [...row].every((cell, x) => cell !== "#" || [-1, 0, 1].every((down) =>
    !before.rows[top + y + down - before.top]?.slice(Math.max(0, start + x - 1), start + x + 2).includes("#"))));
}

/** A "j" has its hook below the letter before it, or else a hole would stand between them. Those of ASCII, by their glyphs. */
function kerning(letters, line) {
  const j = letters.findIndex(({ code }) => code === 0x6a), { top, rows } = letters[j];
  const blank = Math.min(...rows.slice(0, line - top).filter((row) => row.includes("#")).map((row) => row.indexOf("#")));
  const pairs = letters.flatMap((before, i) => before.code > 0x20 && before.code < 0x7f && isApart(before, letters[j], blank) ? [[i + 1, j + 1, -blank * UNIT]] : []);
  const n = pairs.length, power = 2 ** Math.floor(Math.log2(n));
  return u16(0, 1, 0, 14 + 6 * n, 1, n, power * 6, Math.log2(power), (n - power) * 6, ...pairs.flat());
}

export function build(font) {
  const { name, bold, line, ascent, descent, capital, small } = font;
  const letters = [...readLetters(font)].map(([letter, glyph]) => ({ code: letter.codePointAt(0), ...glyph })).sort((a, b) => a.code - b.code);
  const missing = { top: line - capital, rows: Array.from({ length: capital }, (_, y) => (y % (capital - 1) ? "#...#" : "#####")) };
  const glyphs = [missing, ...letters].map((glyph) => ({ ...outlineOf(glyph.rows, glyph.top, line), advance: (glyph.rows[0].length + 1) * UNIT }));
  const boxes = glyphs.filter(({ points }) => points).map(({ box }) => box);
  const box = [0, 1].map((i) => Math.min(...boxes.map((b) => b[i]))).concat([2, 3].map((i) => Math.max(...boxes.map((b) => b[i]))));
  const em = (ascent + descent) * UNIT, [up, down] = [ascent * UNIT, descent * UNIT];
  const widest = Math.max(...glyphs.map(({ advance }) => advance));
  let at = 0;
  const places = [0, ...glyphs.map(({ data }) => (at += data.length))];
  const style = bold ? "Bold" : "Regular", script = `${name.replaceAll(" ", "")}-${style}`;
  const words = [[0, "Drawn for Port Harbour. MIT License."], [1, name], [2, style], [3, script], [4, `${name} ${style}`], [5, "Version 1.0"], [6, script]];
  let offset = 0;
  const strings = words.map(([id, text]) => { const b = Buffer.from(text, "utf16le").swap16(); const entry = u16(3, 1, 0x409, id, b.length, offset); offset += b.length; return { b, entry }; });
  const mac = (bold ? 1 : 0);
  const tables = {
    "OS/2": Buffer.concat([
      u16(4, Math.round(glyphs.reduce((sum, { advance }) => sum + advance, 0) / glyphs.length), bold ? 700 : 400, 5, 0),
      u16(em / 2, em / 2, 0, em / 8, em / 2, em / 2, 0, em / 3, UNIT, 4 * UNIT, 0), Buffer.from([2, 11, bold ? 8 : 6, 9, 0, 0, 0, 0, 0, 0]), u32(15, 0, 0, 0),
      Buffer.from("PHRB"), u16(bold ? 0x20 : 0x40, 32, 0x25cf, up, -down, 0, up, down), u32(1, 0), u16(small * UNIT, capital * UNIT, 0, 32, 1)
    ]),
    cmap: characterMap(letters.map(({ code }) => code)),
    glyf: Buffer.concat(glyphs.map(({ data }) => data)),
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, em), Buffer.alloc(16), u16(...box, mac, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(up, -down, 0, widest, 0, 0, widest, 1, 0, 0, 0, 0, 0, 0, 0, glyphs.length)]),
    hmtx: u16(...glyphs.flatMap(({ advance, box: [left] }) => [advance, left])),
    kern: kerning(letters, line),
    loca: u32(...places),
    maxp: Buffer.concat([u32(0x10000), u16(glyphs.length, Math.max(...glyphs.map(({ points }) => points)), Math.max(...glyphs.map(({ contours }) => contours)), 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name: Buffer.concat([u16(0, words.length, 6 + 12 * words.length), ...strings.map(({ entry }) => entry), ...strings.map(({ b }) => b)]),
    post: Buffer.concat([u32(0x30000, 0), u16(-UNIT, UNIT), u32(0, 0, 0, 0, 0)])
  };
  const names = Object.keys(tables).sort(), n = names.length, power = 2 ** Math.floor(Math.log2(n));
  const head = Buffer.concat([u32(0x10000), u16(n, power * 16, Math.log2(power), (n - power) * 16)]);
  let place = 12 + 16 * n;
  const directory = Buffer.concat(names.map((tag) => { const b = tables[tag], entry = Buffer.concat([Buffer.from(tag), u32(sumOf(b), place, b.length)]); place += padded(b).length; return entry; }));
  const plain = Buffer.concat([head, directory, ...names.map((tag) => padded(tables[tag]))]);
  tables.head.writeUInt32BE((0xb1b0afba - sumOf(plain)) >>> 0, 8);

  // As WOFF, each table packed on its own
  let start = 44 + 20 * n;
  const packed = names.map((tag) => {
    const b = tables[tag], small = deflateSync(b, { level: 9 }), data = small.length < b.length ? small : b;
    const adjusted = tag === "head" ? Buffer.concat([b.subarray(0, 8), u32(0), b.subarray(12)]) : b;
    const entry = Buffer.concat([Buffer.from(tag), u32(start, data.length, b.length, sumOf(adjusted))]);
    start += padded(data).length;
    return { entry, data };
  });
  const total = 12 + 16 * n + names.reduce((sum, tag) => sum + padded(tables[tag]).length, 0);
  return Buffer.concat([
    Buffer.from("wOFF"), u32(0x10000, start), u16(n, 0), u32(total), u16(1, 0), u32(0, 0, 0, 0, 0), ...packed.map(({ entry }) => entry), ...packed.map(({ data }) => padded(data))
  ]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = new URL("../src/fonts/", import.meta.url);
  fs.mkdirSync(directory, { recursive: true });
  for (const font of FONTS) {
    const name = font.file + (font.bold ? "-bold" : "") + ".woff";
    const data = build(font);
    fs.writeFileSync(new URL(name, directory), data);
    console.log(name, data.length);
  }
}
