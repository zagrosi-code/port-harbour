// Adds to the text of a settings file, and leaves everything else in it as it is.
import { isDeepStrictEqual } from "node:util";

/** A bracket, a colon, a comma, a text in quotes, a number or a word. */
interface Token {
  mark: string;
  start: number;
  end: number;
  /** How many brackets are open around it. Both of a pair have the same number. */
  depth: number;
}

/**
 * Adds entries to the object at `key`. VS Code would write that object anew, and lose the comments in it. There is no
 * answer if the text does not say there what VS Code has read, `known`, or if a port stands there already.
 */
export function withEntries(text: string, key: string, known: object, added: ReadonlyMap<number, string>): string | undefined {
  const tokens = tokensOf(text);
  const open = tokens.findIndex(({ mark, depth }, i) => depth === 1 && mark === "{" && tokens[i - 2]?.mark === JSON.stringify(key));
  const close = tokens.findIndex(({ depth }, i) => i > open && depth === 1);
  if (open < 0 || close < 0 || !isDeepStrictEqual(valueOf(tokens.slice(open, close + 1)), known)) return undefined;
  if ([...added.keys()].some((port) => port in known)) return undefined;

  const isEmpty = close === open + 1;
  const last = tokens[close - 1];
  const inside = text.slice(tokens[open].end, tokens[close].start);
  // A comment behind the last entry belongs to that one.
  const end = tokens[open].end + inside.trimEnd().length;
  const [indent] = /^[ \t]*/.exec(text.slice(0, last.start).split(/[\r\n]/).at(-1) ?? "") ?? [""];
  const lineBreak = /[\r\n]/.test(inside) && (text.includes("\r\n") ? "\r\n" : "\n") + indent.repeat(isEmpty ? 2 : 1);
  const entries = [...added].map(([port, name]) => `"${port}": ${JSON.stringify(name)}`).join("," + (lineBreak || " "));
  return text.slice(0, last.end) + (isEmpty || last.mark === "," ? "" : ",") + text.slice(last.end, end)
    + (lineBreak || (isEmpty ? "" : " ")) + entries + text.slice(end);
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
