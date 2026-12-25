// Adds to the text of a settings file, and leaves everything else in it as it is.
import { isDeepStrictEqual } from "node:util";
import { fields } from "./fields";

/** A bracket, a colon, a comma, a text in quotes, a number or a word. */
interface Token {
  mark: string;
  start: number;
  end: number;
  /** How many brackets are open around it. Both of a pair have the same number. */
  depth: number;
}

/**
 * Adds entries to the object at `key`, but for ports that have a name there. VS Code would write that object anew, and
 * lose the comments in it. There is no answer if it is not certain that the longer text says just this and what the text
 * said before. A key that stands there twice is an error, since VS Code reads the last one and writes the first.
 */
export function withEntries(text: string, key: string, added: ReadonlyMap<number, string>): string | undefined {
  const tokens = tokensOf(text);
  const before = fields(valueOf(tokens));
  const known = fields(before[key]);
  const missing = [...added].filter(([port]) => typeof known[port] !== "string");
  const isKey = ({ mark, depth }: Token, i: number) => depth === 1 && mark === JSON.stringify(key) && tokens[i + 1]?.mark === ":";
  if (tokens.filter(isKey).length > 1) throw new Error("it stands in the file more than once");
  const open = tokens.findIndex(isKey) + 2;
  const close = tokens.findIndex(({ depth }, i) => i > open && depth === 1);
  if (open < 2 || close < 0 || missing.some(([port]) => port in known)) return undefined;
  if (!missing.length) return text;

  const isEmpty = close === open + 1;
  const last = tokens[close - 1];
  const inside = text.slice(tokens[open].end, tokens[close].start);
  // A comment behind the last entry belongs to that one.
  const end = tokens[open].end + inside.trimEnd().length;
  const [indent] = /^[ \t]*/.exec(text.slice(0, last.start).split(/[\r\n]/).at(-1) ?? "") ?? [""];
  const lineBreak = /[\r\n]/.test(inside) && (text.includes("\r\n") ? "\r\n" : "\n") + indent.repeat(isEmpty ? 2 : 1);
  const entries = missing.map(([port, name]) => `"${port}": ${JSON.stringify(name)}`).join("," + (lineBreak || " "));
  const longer = text.slice(0, last.end) + (isEmpty || last.mark === "," ? "" : ",") + text.slice(last.end, end)
    + (lineBreak || (isEmpty ? "" : " ")) + entries + text.slice(end);
  const wanted = { ...before, [key]: { ...known, ...Object.fromEntries(missing) } };
  return isDeepStrictEqual(valueOf(tokensOf(longer)), wanted) ? longer : undefined;
}

/** None if something in the text makes no sense. */
function tokensOf(text: string) {
  const next = /(\s+|\/\/[^\r\n]*|\/\*[^]*?\*\/)|"[^"\\\r\n]*(?:\\.[^"\\\r\n]*)*"|[{}[\],:]|[^\s{}[\],:"/]+/y;
  const tokens: Token[] = [];
  let depth = 0;
  while (next.lastIndex < text.length) {
    const start = next.lastIndex;
    const [mark, passed] = next.exec(text) ?? [];
    if (mark === undefined) return [];
    if (passed !== undefined) continue;
    if (mark === "}" || mark === "]") depth--;
    tokens.push({ mark, start, end: next.lastIndex, depth });
    if (mark === "{" || mark === "[") depth++;
  }
  return tokens;
}

/** What these tokens say. Unlike in other JSON, a comma may stand before a closing bracket. */
function valueOf(tokens: readonly Token[]): unknown {
  const isNeeded = ({ mark }: Token, i: number) => mark !== "," || !["}", "]"].includes(tokens[i + 1].mark);
  try {
    return JSON.parse(tokens.filter(isNeeded).map(({ mark }) => mark).join(" "));
  } catch {
    return undefined;
  }
}
