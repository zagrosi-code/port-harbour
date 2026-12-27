// The ports that the projects of a window expect: who is there, and how that reads. Nothing here touches VS Code or the
// page.
import type { ServerName } from "./identity";
import type { RowRef } from "./listeners";
import { serverLabel } from "./log";

/** Nobody, the project's own server, one of which nobody can tell whose it is, or one that surely is somebody else's. */
export type ExpectedState = { is: "missing" } | { is: "up" | "unclear" | "taken"; by: ServerName; row: RowRef };

/** How a task has ended that should have started a server. */
export interface TaskEnd {
  by: string;
  /** Nobody knows it of one that was stopped. */
  code?: number;
  /** Whether VS Code could not launch it. */
  isUnlaunched?: boolean;
}

/** What has become of a start as long as nobody listens. A minute without a server is no end, only a long silence. */
export type StartState = { is: "coming" | "silent" } | ({ is: "ended" } & TaskEnd);

export interface ExpectedPort {
  port: number;
  /** What the project calls it. It can be empty. */
  label: string;
  /** Which folder expects it, where the window has several. */
  folder?: string;
  /** Missing as long as nobody looks. */
  now?: ExpectedState;
  /** The next port that nobody has, beside one that is taken. */
  free?: number;
  /** What the user has picked to start its server, by its name. */
  starter?: string;
  /** Missing if nothing was started, and while somebody listens. */
  start?: StartState;
  /** Whether a terminal shows what the task of its server says or has said. */
  hasTerminal?: boolean;
}

/** A port as people write it: a whole number from 1 to 65535. */
export function readPort(text: string): number | undefined {
  return /^[1-9]\d{0,4}$/.test(text) && Number(text) <= 65535 ? Number(text) : undefined;
}

export const NOBODY = "Nothing listens";

type Presence = Pick<ExpectedPort, "now" | "free" | "starter" | "start">;

/** Who is there or on the way, for a line that has the port already. */
export function presenceLabel(entry: Presence) {
  const answer = answerTo(entry).join(". ");
  return entry.now?.is === "taken" ? `Taken by ${answer}` : answer;
}

/** The same in pieces, beside the word for the state: who has the port, and which one is free instead. */
export function answerTo({ now, free, starter, start }: Presence): string[] {
  if (!now) return ["Not known right now"];
  if (now.is === "missing") {
    if (!start) return [NOBODY];
    if (start.is === "ended") return [endLabel(start)];
    return [`${starter} ${start.is === "coming" ? "is on its way" : "was started, but nothing listens yet"}`];
  }
  if (now.is === "up") return ["Listening"];
  if (now.is === "unclear") return [`${serverLabel(now.by)} listens`];
  return [serverLabel(now.by), ...(free === undefined ? [] : [`${free} is free`])];
}

export function endLabel({ by, code, isUnlaunched }: TaskEnd) {
  if (isUnlaunched) return `${by} could not be launched`;
  return `${by} ended${code === undefined ? "" : ` with exit code ${code}`}`;
}

/** What a port is for, for whoever points at its berth or at a vessel there. */
export function purposeLabel({ label, folder }: ExpectedPort) {
  return `Expected here${folder ? ` by ${folder}` : ""}${label ? `: ${label}` : ""}`;
}

/** How many of them have a server. One of which nobody can tell may well be it. Nothing as long as nobody looks. */
export function countPresent(expected: readonly ExpectedPort[]): number | undefined {
  if (!expected.some(({ now }) => now)) return undefined;
  return expected.filter(({ now }) => now?.is === "up" || now?.is === "unclear").length;
}

/** How many of them are up, in words that claim nothing of a server of which nobody can tell whose it is. */
export function upLabel(expected: readonly ExpectedPort[]): string | undefined {
  if (!expected.some(({ now }) => now)) return undefined;
  const [up, unclear] = ["up", "unclear"].map((is) => expected.filter(({ now }) => now?.is === is).length);
  if (unclear && !up) return `${unclear} of ${expected.length} expected may be up`;
  return `${up} of ${expected.length} expected are up${unclear ? `, ${unclear} may be` : ""}`;
}
