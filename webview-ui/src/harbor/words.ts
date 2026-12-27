import type { ExpectedPort } from "../../../src/expected";
import { isLate } from "../state";
import { LATE, STATE_WORDS } from "../signs";
import { COAT } from "./pilot";

// What a plate says below its number as long as a port is not as its project expects it. Whoever is well has no word.

export type Word = "taken" | "missing" | "failed" | "late" | "starting";

/** What is written on cream, amber and red */
export const INK = "#1d1712";
const AMBER = { background: "#ffb84d", text: INK };

/** The words, each on a colour of its own that stands nowhere else in the harbour. */
export const WORDS: Record<Word, { word: string; background: string; text: string }> = {
  taken: { word: STATE_WORDS.taken.toUpperCase(), background: "#ff7a6b", text: INK },
  missing: { word: STATE_WORDS.missing.toUpperCase(), ...AMBER },
  failed: { word: "FAILED", ...AMBER },
  late: { word: LATE.toUpperCase(), ...AMBER },
  starting: { word: STATE_WORDS.starting.toUpperCase(), ...COAT }
};

/** Whether its task ended with an error, or never got that far. One that somebody has stopped has not failed. */
const hasFailed = ({ start }: ExpectedPort) => start?.is === "ended" && Boolean(start.isUnlaunched || start.code);

/**
 * What the berth of a port says that nobody listens at, or nothing as long as nobody knows. Of several folders that expect
 * one port, the one counts whose server is nearest.
 */
export function wordForEmpty(expected: readonly ExpectedPort[]): Exclude<Word, "taken"> | undefined {
  if (expected.some(({ start }) => start?.is === "coming")) return "starting";
  if (expected.some(isLate)) return "late";
  if (expected.some(hasFailed)) return "failed";
  return expected.some(({ now }) => now?.is === "missing") ? "missing" : undefined;
}

/** Whether nobody can tell if the server at a port is the one that is expected there */
export const isUnclear = (expected: readonly ExpectedPort[]) =>
  expected.length > 0 && expected.every(({ now }) => now?.is === "unclear");

/** Whether the pilot boat waits in the berth: as long as a server is on its way, however late. */
export const isAwaited = (word?: Word) => word === "starting" || word === "late";
