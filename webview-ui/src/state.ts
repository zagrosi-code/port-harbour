import type { ExpectedPort } from "../../src/expected";
import { counted } from "../../src/text";
import { LATE, STATE_WORDS } from "./signs";
import { activityLabel, type Conn } from "./types";

/** What there is to know about a port at a glance. Every sign in the picture, in the lists and in the help shows one of these. */
export type PortState = "missing" | "starting" | "idle" | "connected" | "taken" | "leftover";

/** Those that need somebody, the worst first */
export const CALLS = ["taken", "missing"] as const satisfies readonly PortState[];

/** The state of a listener, which some project may expect to be another one. */
export function stateOf({ clients, leftover }: Conn, expected: readonly ExpectedPort[] = []): PortState {
  if (expected.some(({ now }) => now?.is === "taken")) return "taken";
  if (clients) return "connected";
  return leftover ? "leftover" : "idle";
}

/** Nobody counts the clients of a UDP socket, nor did older scanners, so neither can be called idle. */
export const isUncounted = (conn: Conn, state: PortState) => state === "idle" && conn.clients === undefined;

/** What a list says of a listener where that is more, or less, than the word for its state */
export function activityOf(conn: Conn, state: PortState) {
  if (state === "connected") return counted(conn.clients ?? 0, "client");
  return isUncounted(conn, state) ? activityLabel(conn) : undefined;
}

/** The state of a port that a project expects, whoever is there. Undefined as long as nobody knows. */
export function expectedState({ now, start }: ExpectedPort): PortState | undefined {
  if (!now) return;
  // A minute without a server is long enough to call for somebody again.
  if (now.is === "missing") return start?.is === "coming" ? "starting" : "missing";
  return now.is === "taken" ? "taken" : "idle";
}

/** Somebody has started it more than a minute ago, and nothing listens yet. It counts as missing and has a word of its own. */
export const isLate = ({ now, start }: ExpectedPort) => now?.is === "missing" && start?.is === "silent";

/** What a list shows of a port: the sign of its state, unless nobody can tell, and a word where the plain one says too little. */
export interface Shown {
  state?: PortState;
  word?: string;
}

/** What stands beside the sign, or in its place */
export const wordOf = ({ state, word }: Shown) => word ?? (state && STATE_WORDS[state]);

export function shownOf(conn: Conn, expected?: readonly ExpectedPort[]): Shown {
  const state = stateOf(conn, expected);
  return { state: isUncounted(conn, state) ? undefined : state, word: activityOf(conn, state) };
}

/** The same of a port that a project expects. `there` is the server at it. If a scan has missed that, nobody can tell what it does. */
export function expectedShown(entry: ExpectedPort, there?: Conn): Shown {
  const state = expectedState(entry);
  if (state === "idle") return there ? shownOf(there) : {};
  return { state, word: isLate(entry) ? LATE : undefined };
}
