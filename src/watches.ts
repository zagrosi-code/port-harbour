// The ports that this window watches: what it keeps of them, and which changes are worth a message. Nothing here
// touches VS Code or the page.
import { isNameless, nameOf, serverName, type Changes, type News, type ServerName, type Sight } from "./changes";
import { clockLabel, isUnseen, serverLabel } from "./log";

declare module "./listeners" {
  interface SocketRow {
    /** Set on every listener at a port that this window watches. */
    watched?: boolean;
  }
}

/** A change counts once it has lasted this long, so a quick restart is none. */
const LASTING = 10_000;
/** What is ready waits this long for others that have only just changed, to be one message with them. */
const PATIENCE = 10_000;
/** After a message a port has to settle for this long, and for twice as long after every other one. */
const SETTLING = 60_000;
/** Once it has been steady for this long, a port has settled for good. */
const STEADY = 600_000;

const UNSEEN = " while Port Harbour was not looking";

/** Who listens at a watched port: the one that is meant, somebody else or nobody. */
export type WatchState = { is: "up" } | { is: "down" } | { is: "taken"; by: ServerName };

const OWNERS = ["folder", "compose", "container", "program"] as const;

/** The folder of a project or its name in Compose. Without a project it is the name of a container or a program. */
interface Owner {
  kind: (typeof OWNERS)[number];
  name: string;
}

export interface Watch {
  port: number;
  name: ServerName;
  /** Missing if the system does not tell whose server it is. Then any will do. */
  owner?: Owner;
  /** What the user knows, because a message said so or because it was so when the watch began. */
  told: WatchState;
}

/** A change that is worth a message. */
export interface Report {
  port: number;
  name: ServerName;
  before: WatchState;
  now: WatchState;
  /** When it was seen, in Unix milliseconds. */
  at: number;
  /** Set if nobody was looking when it happened. */
  unseen: boolean;
}

/** What the views know of a watch. */
export type WatchedPort = Pick<Watch, "port" | "name"> & { now: WatchState };

interface Watched {
  watch: Watch;
  now: WatchState;
  /** When this began, by the computer's uptime and by the clock. */
  since: number;
  at: number;
  unseen: boolean;
  /** How many messages there were since the port was last steady. */
  messages: number;
}

export class Watches {
  private readonly ports = new Map<number, Watched>();
  private hasLooked = false;

  constructor(kept: readonly Watch[]) {
    for (const watch of kept) this.keep(watch);
  }

  /** In the order of their ports. */
  get all(): readonly Watched[] {
    return [...this.ports.values()].sort((a, b) => a.watch.port - b.watch.port);
  }

  has(port: number) {
    return this.ports.has(port);
  }

  /** Who listens at a watched port: the one that is meant, if it is there. */
  serverAt(port: number, changes: Changes): Sight | undefined {
    const servers = changes.serversAt(port);
    return servers.find((server) => isMeant(server, this.ports.get(port)?.watch.owner)) ?? servers[0];
  }

  /** Watches the port of a server that listens now. */
  begin(server: Sight) {
    this.keep({ port: server.row.port, name: nameOf(server), owner: ownerOf(server), told: { is: "up" } });
  }

  end(port: number) {
    this.ports.delete(port);
  }

  /** Takes note of who listens now, and gives what a message has to say. */
  look(changes: Changes, news: News): Report[] {
    const { ts, uptime, from } = news.look;
    for (const watched of this.ports.values()) {
      const { port } = watched.watch;
      const now = stateOf(watched.watch, changes.serversAt(port));
      if (isSame(now, watched.now)) continue;
      // The entry has the time of the first frame that showed it. The first look has none, for it compares nothing.
      const entry = news.changes.find((change) => change.port === port);
      const unseen = entry ? isUnseen(entry) : from !== undefined || !this.hasLooked;
      if (uptime - watched.since >= STEADY) watched.messages = 0;
      Object.assign(watched, { now, since: uptime, at: entry?.at ?? ts, unseen });
    }
    this.hasLooked = true;
    const untold = [...this.ports.values()].filter(({ watch, now }) => !isSame(now, watch.told));
    const isReady = (watched: Watched, delay = 0) => uptime - watched.since >= patienceFor(watched) + delay;
    const ready = untold.filter((watched) => isReady(watched));
    const isTime = !untold.some(({ since }) => uptime - since < LASTING) || ready.some((watched) => isReady(watched, PATIENCE));
    return isTime ? ready.map(report) : [];
  }

  private keep(watch: Watch) {
    this.ports.set(watch.port, { watch, now: watch.told, since: 0, at: 0, unseen: false, messages: 0 });
  }
}

function report(watched: Watched): Report {
  const { watch, now, at, unseen } = watched;
  const { port, name, told: before } = watch;
  watched.messages++;
  watch.told = now;
  return { port, name, before, now, at, unseen };
}

/** How long a change has to last before it is told. */
function patienceFor({ messages }: Watched) {
  return messages ? Math.min(SETTLING * 2 ** (messages - 1), STEADY) : LASTING;
}

function stateOf({ owner }: Watch, servers: readonly Sight[]): WatchState {
  if (servers.some((server) => isMeant(server, owner))) return { is: "up" };
  return servers.length ? { is: "taken", by: nameOf(servers[0]) } : { is: "down" };
}

/** A project's server can be another process, or another framework, than the one that was watched first. */
function isMeant(server: Sight, owner?: Owner) {
  if (!owner) return true;
  // While no view is open, nobody asks Docker for names.
  if (isNameless(server)) return owner.kind === "compose" || owner.kind === "container";
  const its = ownerOf(server);
  return its?.kind === owner.kind && its.name === owner.name;
}

function ownerOf(server: Sight): Owner | undefined {
  const { row, container } = server;
  if (isNameless(server)) return undefined;
  if (container) return container.project ? { kind: "compose", name: container.project } : { kind: "container", name: container.name };
  return row.project_root ? { kind: "folder", name: row.project_root } : { kind: "program", name: row.process };
}

/** Whether a message would say the same of both. */
function isSame(a: WatchState, b: WatchState) {
  return a.is === b.is && (a.is !== "taken" || b.is !== "taken" || shortName(a.by) === shortName(b.by));
}

/** One message for all of these. */
export function reportText(reports: readonly Report[]) {
  if (reports.length === 1) return singleText(reports[0]);
  const groups = Object.entries({ down: "Stopped", taken: "Replaced", up: "Back" }).flatMap(([is, word]) => {
    const names = reports.filter(({ now }) => now.is === is).map(({ port, name, now }) =>
      `${shortName(name)} (${port})${now.is === "taken" ? ` by ${shortName(now.by, "another program")}` : ""}`);
    return names.length ? `${word}: ${listed(names)}.` : [];
  });
  const isUnseen = reports.some(({ unseen }) => unseen);
  return `${reports.length} watched ports changed${isUnseen ? UNSEEN : ""}. ${groups.join(" ")}`;
}

function singleText({ port, name, before, now, at, unseen }: Report) {
  const where = `port ${port}${unseen ? UNSEEN : ` at ${clockLabel(at)}`}`;
  if (now.is === "up") return `${shortName(name)} came back to ${where}.`;
  const by = now.is === "taken" && shortName(now.by, "Another program");
  if (by && before.is !== "up") return `${by} started listening on ${where}, in place of ${shortName(name, "the server")}.`;
  const who = before.is === "taken" ? shortName(before.by, "Another program") : shortName(name);
  return `${who} stopped listening on ${where}.${by ? ` ${by} listens there now.` : ""}`;
}

/** A project says more than its framework. A container has a name of its own. */
export function shortName({ project, program, container }: ServerName, unknown = "The server") {
  return container ?? project ?? program ?? unknown;
}

/** What a list says of a watched port. */
export function stateLabel(now: WatchState) {
  if (now.is === "taken") return `Now ${serverLabel(now.by)}`;
  return now.is === "up" ? "Listening" : "Nothing listens";
}

/** The first few of many. */
function listed(names: readonly string[]) {
  const rest = names.length - 3;
  return rest > 1 ? `${names.slice(0, 3).join(", ")} and ${rest} more` : names.join(", ");
}

/** What VS Code has kept. Another version may have written it, so whatever is not a watch is left out. */
export function readWatches(kept: unknown): Watch[] {
  if (!Array.isArray(kept)) return [];
  return kept.flatMap((entry: unknown) => {
    const { port, name, owner, told } = partsOf(entry);
    const isPort = typeof port === "number" && Number.isInteger(port) && port > 0 && port <= 65535;
    const its = readOwner(owner);
    const state = readState(told);
    return isPort && state && (its || owner === undefined) ? [{ port, name: readName(name), owner: its, told: state }] : [];
  });
}

function readName(value: unknown) {
  const { project, program, container } = partsOf(value);
  return serverName({ project, program, container });
}

function readOwner(value: unknown): Owner | undefined {
  const { kind, name } = partsOf(value);
  const known = OWNERS.find((owner) => owner === kind);
  return known && typeof name === "string" && name ? { kind: known, name } : undefined;
}

function readState(value: unknown): WatchState | undefined {
  const { is, by } = partsOf(value);
  if (is === "up" || is === "down") return { is };
  return is === "taken" ? { is, by: readName(by) } : undefined;
}

function partsOf(value: unknown) {
  return (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
}
