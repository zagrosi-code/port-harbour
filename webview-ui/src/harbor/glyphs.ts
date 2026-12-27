/** A drawn letter: the row it begins in, and its rows, in which "#" is a filled pixel. */
export interface Glyph {
  top: number;
  rows: string[];
}

/**
 * Reads letters from lines of a name, the first row and the rows. Every other line is a remark.
 * A bold letter is the plain one with wider strokes, unless a line that begins with "bold" draws it anew.
 */
export function readGlyphs(text: string, bold = false): Map<string, Glyph> {
  const glyphs = new Map<string, Glyph>();
  for (const line of text.split(/\r?\n/)) {
    const isDrawnBold = line.startsWith("bold ");
    const [letter, top, ...rows] = line.split(" ").slice(isDrawnBold ? 1 : 0);
    if (!rows.length || !/^\d+$/.test(top) || (isDrawnBold && !bold)) continue;
    glyphs.set(letter, { top: Number(top), rows: bold && !isDrawnBold ? embolden(rows) : rows });
  }
  return glyphs;
}

/** The same rows with every stroke one pixel wider */
function embolden(rows: string[]) {
  return rows.map((row) => [...`${row}.`].map((cell, x) => (cell === "#" || row[x - 1] === "#" ? "#" : ".")).join(""));
}

/** The unbroken stretches of a picture written in rows of "#". */
export function strokesOf(rows: string[]) {
  return rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map((run) => ({ x: run.index, y, w: run[0].length })));
}
