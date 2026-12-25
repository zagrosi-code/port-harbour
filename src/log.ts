// The log: what it keeps, how it reads, and what a file of it holds. The host and the page share this.
import type { Change } from "./changes";
import type { ServerName } from "./identity";
import { ageLabel } from "./rows";
import { counted } from "./text";

/** Beyond this the oldest are dropped. */
const MOST_ENTRIES = 500;

export const LOG_SCOPES = ["All", "Started", "Stopped", "Restarted", "Replaced"] as const;
export type LogScope = (typeof LOG_SCOPES)[number];

/** The log with these changes, the newest first. An entry that was put right keeps its place. */
export function withChanges(log: readonly Change[], changes: readonly Change[]): Change[] {
  const told = new Map(changes.map((change) => [change.id, change]));
  const known = log.map((entry) => {
    const now = told.get(entry.id) ?? entry;
    told.delete(entry.id);
    return now;
  });
  return [...[...told.values()].reverse(), ...known].slice(0, MOST_ENTRIES);
}

export function filterLog(log: readonly Change[], scope: LogScope, query: string) {
  const wanted = query.trim().toLowerCase();
  return log.filter(({ kind, port, server, previous }) => {
    if (scope !== "All" && scope.toLowerCase() !== kind) return false;
    return [String(port), serverLabel(server), previous && serverLabel(previous)].some((text) => text?.toLowerCase().includes(wanted));
  });
}

export function serverLabel(name: ServerName) {
  return nameParts(name).join(" · ");
}

/** Somebody else at the port of `known`, who can have the same names. */
export function otherLabel(other: ServerName, known: ServerName) {
  const label = serverLabel(other);
  return label === serverLabel(known) ? `another ${label}` : label;
}

/** What runs there first and then whose it is, as in the list of sockets. */
export function nameParts({ container, program, project }: ServerName) {
  const parts = [container, program, project].filter((part) => part !== undefined);
  return parts.length ? parts : ["Unknown program"];
}

/** Whether nobody saw when it happened. The time from which several restarts are counted is another matter. */
export function isUnseen(entry: Change) {
  return entry.from !== undefined && !isRow(entry);
}

/** Whether it tells of several restarts, one soon after another. */
function isRow({ kind, restarts = 0 }: Change) {
  return restarts > (kind === "stopped" ? 0 : 1);
}

/** When an entry got its place in the log. It keeps that while more restarts follow. */
export function placedAt(entry: Change) {
  return (isRow(entry) && entry.from) || entry.at;
}

/** What happened, for a line that has the time and the server already. */
export function eventLabel(entry: Change) {
  const { kind, server, previous = {}, restarts = 0 } = entry;
  const events = {
    started: "Started",
    stopped: `Stopped${restarts ? ` after ${counted(restarts, "restart")}` : ""}`,
    restarted: `Restarted${restarts > 1 ? ` ${restarts} times` : ""}`,
    replaced: `Took over from ${otherLabel(previous, server)}`
  };
  return `${events[kind]}${isUnseen(entry) ? " while nobody was looking" : ""}`;
}

/** How long the server had been up, or the one that it replaced. Goes on from what happened. */
export function uptimeLabel(entry: Change) {
  const { kind, up } = entry;
  // A minimum of less than a minute says nothing.
  if (!up || (up.atLeast && up.ms < 60_000)) return "";
  const time = `${up.atLeast ? "at least " : ""}${ageLabel(0, up.ms)}`;
  return `${kind === "replaced" ? "which " : ""}had been up ${time}${isRow(entry) ? " before" : ""}`;
}

/** Local time and how far it is from UTC, such as 2026-12-24T14:02:05+01:00. */
export function localTime(at: number) {
  const ahead = -new Date(at).getTimezoneOffset();
  const [hours, minutes] = [Math.floor(Math.abs(ahead) / 60), Math.abs(ahead) % 60].map((part) => String(part).padStart(2, "0"));
  return `${new Date(at + ahead * 60_000).toISOString().slice(0, 19)}${ahead < 0 ? "-" : "+"}${hours}:${minutes}`;
}

/** The time of a day in hours and minutes. */
export function clockLabel(at: number) {
  return localTime(at).slice(11, 16);
}

const COLUMNS = [
  "time", "from", "event", "restarts", "port", "project", "program", "container", "up_seconds", "up_at_least",
  "replaced_project", "replaced_program", "replaced_container"
] as const;

type Cells = Partial<Record<(typeof COLUMNS)[number], string | number | boolean>>;

/** The tab says all of this, and nothing else of an entry gets into a file. */
function cellsOf({ kind, port, server, previous, at, from, up, restarts }: Change): Cells {
  return {
    time: localTime(at), from: from && localTime(from), event: kind, restarts, port,
    project: server.project, program: server.program, container: server.container,
    up_seconds: up && Math.round(up.ms / 1000), up_at_least: up?.atLeast,
    replaced_project: previous?.project, replaced_program: previous?.program, replaced_container: previous?.container
  };
}

/** A file of these entries, the oldest first. */
export function logFile(log: readonly Change[], format: "csv" | "json") {
  const entries = log.map(cellsOf).reverse();
  if (format === "json") return `${JSON.stringify(entries, null, 2)}\n`;
  const lines = [[...COLUMNS], ...entries.map((entry) => COLUMNS.map((column) => entry[column]))];
  return lines.map((line) => `${line.map(csvCell).join(",")}\r\n`).join("");
}

/**
 * Where a spreadsheet would run text as a formula, also in full-width characters. Many countries separate lists by
 * semicolons, and there the rest of a cell after one is a cell of its own, whose quotes may only wrap what follows.
 */
const FORMULA = /(?<=^|[;\r\n])(?=[\s"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])|^(?=[\t\r\n])/g;

/** The apostrophe makes a formula plain text. */
export function csvCell(value?: string | number | boolean) {
  return typeof value === "string" ? `"${value.replace(FORMULA, "'").replaceAll('"', '""')}"` : String(value ?? "");
}
