// The ports that the projects of a window expect: who is there, and how that reads. Nothing here touches VS Code or the
// page.
import type { ServerName } from "./identity";
import type { RowRef } from "./listeners";
import { serverLabel } from "./log";

/** Nobody, the project's own server, one of which nobody can tell whose it is, or one that surely is somebody else's. */
export type ExpectedState = { is: "missing" } | { is: "up" | "unclear" | "taken"; by: ServerName; row: RowRef };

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
}

/** A port as people write it: a whole number from 1 to 65535. */
export function readPort(text: string): number | undefined {
  return /^[1-9]\d{0,4}$/.test(text) && Number(text) <= 65535 ? Number(text) : undefined;
}

export const NOBODY = "Nothing listens";

/** Who is there, for a line that has the port already. */
export function presenceLabel({ now, free }: ExpectedPort) {
  if (!now) return "Not known right now";
  if (now.is === "missing") return NOBODY;
  if (now.is === "up") return "Listening";
  if (now.is === "unclear") return `${serverLabel(now.by)} listens`;
  return `Taken by ${serverLabel(now.by)}${free === undefined ? "" : `. ${free} is free`}`;
}

/** What a port is for, for whoever points at its berth or at a vessel there. */
export function purposeLabel({ label, folder, now }: ExpectedPort) {
  return `${now?.is === "taken" ? "Taken. " : ""}Expected here${folder ? ` by ${folder}` : ""}${label ? `: ${label}` : ""}`;
}

/** How many of them have a server. One of which nobody can tell may well be it. Nothing as long as nobody looks. */
export function countPresent(expected: readonly ExpectedPort[]): number | undefined {
  if (!expected.some(({ now }) => now)) return undefined;
  return expected.filter(({ now }) => now?.is === "up" || now?.is === "unclear").length;
}
