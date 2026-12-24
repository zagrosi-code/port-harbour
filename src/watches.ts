// The ports that this window watches: what it keeps of them, and which changes are worth a message. Nothing here
// touches VS Code or the page.
import type { Changes, News, Renamed } from "./changes";
import { isNameless, nameOf, serverName, type ServerName, type Sight } from "./identity";
import { clockLabel, isUnseen, otherLabel } from "./log";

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
/** Of a server that keeps changing its name, only so many are kept. */
const MOST_OWNERS = 8;

const UNSEEN = " while Port Harbour was not looking";

/** Who listens at a watched port: the one that is meant, somebody else or nobody. */
type WatchState = { is: "up" } | { is: "down" } | { is: "taken"; by: ServerName };

const OWNERS = ["folder", "compose", "container", "program"] as const;

/** The folder of a project or its name in Compose. Without a project it is the name of a container or a program. */
interface Owner {
  kind: (typeof OWNERS)[number];
  name: string;
  /** Which project of the folder it is, for one repository can hold several. */
  project?: string;
}

export interface Watch {
  port: number;
  name: ServerName;
  /** Several if the server got another name while it ran. None if the system does not tell whose it is: then any will do. */
  owners: readonly Owner[];
  /** What the user knows, because a message said so or because it was so when the watch began. */
  told: WatchState;
}

interface Moment {
  /** When it was seen, in Unix milliseconds. */
  at: number;
  /** Set if nobody was looking when it happened. */
  unseen: boolean;
}

/** A change that is worth a message. */
export interface Report extends Moment {
  watch: Watch;
  before: WatchState;
  now: WatchState;
}

/** What the views know of a watch. While nobody looks, or only Docker could tell, nobody knows who listens there now. */
export type WatchedPort = Pick<Watch, "port" | "name"> & { now?: WatchState };

interface Watched {
  watch: Watch;
  /** Who listens there or, as long as only Docker could tell, who did before. */
  now: WatchState;
  /** When somebody came of whom only Docker can tell who it is. */
  unclear?: Moment;
  /** When this began, by the computer's uptime. */
  since: number;
  began: Moment;
  /** When that ended which the user knows of. */
  ended: Moment;
  /** How many messages there were since the port was last steady. */
  messages: number;
}

export class Watches {
  private readonly ports = new Map<number, Watched>();
  /** When somebody looked again after a time in which nobody did, by the computer's uptime. */
  private woke = -Infinity;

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

  /** Whether this very watch goes on. Its port can have a newer one. */
  isCurrent(watch: Watch) {
    return this.ports.get(watch.port)?.watch === watch;
  }

  /** Who listens at a watched port: the one that is meant, if it is there. */
  serverAt(port: number, changes: Changes): Sight | undefined {
    const servers = changes.serversAt(port);
    return servers.find((server) => isMeant(server, this.ports.get(port)?.watch.owners ?? [])) ?? servers[0];
  }

  /** Watches the port of a server that listens now. */
  begin(server: Sight) {
    const owner = ownerOf(server);
    this.keep({ port: server.row.port, name: nameOf(server), owners: owner ? [owner] : [], told: { is: "up" } });
  }

  end(port: number) {
    this.ports.delete(port);
  }

  /** Takes note of who listens now, and gives what a message has to say. */
  look(changes: Changes, news: News): Report[] {
    const { ts, uptime } = news.look;
    for (const watched of this.ports.values()) {
      const { watch } = watched;
      for (const renamed of news.renamed) if (renamed.now.row.port === watch.port) follow(watched, renamed);
      const now = stateOf(watch, changes.serversAt(watch.port));
      // The newest entry has the time of the first frame that showed it. Without one it was so before anybody looked.
      const entry = news.changes.filter(({ port }) => port === watch.port).at(-1);
      const began = entry ? { at: entry.at, unseen: isUnseen(entry) } : watched.unclear ?? { at: ts, unseen: true };
      watched.unclear = now ? undefined : began;
      if (!now || isSame(now, watched.now)) continue;
      if (uptime - watched.since >= STEADY) watched.messages = 0;
      if (isSame(watched.now, watch.told)) watched.ended = began;
      Object.assign(watched, { now, since: uptime, began });
    }
    // The first looks after a sleep can miss a server, or not know yet whose it is.
    if (news.look.from !== undefined) this.woke = uptime;
    if (uptime - this.woke <= LASTING) return [];
    const untold = [...this.ports.values()].filter(({ watch, now, unclear }) => !unclear && !isSame(now, watch.told));
    const lasting = untold.filter(({ since }) => uptime - since >= LASTING);
    const isReady = (delay: number) => untold.some((watched) => uptime - watched.since >= patienceFor(watched) + delay);
    // One message speaks of all that has lasted, for one event can hit several ports.
    return isReady(lasting.length < untold.length ? PATIENCE : 0) ? lasting.map(report) : [];
  }

  private keep(watch: Watch) {
    const began = { at: 0, unseen: true };
    this.ports.set(watch.port, { watch, now: watch.told, since: 0, began, ended: began, messages: 0 });
  }
}

/** Takes the user for told. A message says when a server stopped or, if none did, when one came. */
function report(watched: Watched): Report {
  const { watch, now, began, ended } = watched;
  const before = watch.told;
  watched.messages++;
  watch.told = now;
  return { watch, before, now, ...(now.is === "down" || before.is === "up" ? ended : began) };
}

/** How long a change has to last before it is told. */
function patienceFor({ messages }: Watched) {
  return messages ? Math.min(SETTLING * 2 ** (messages - 1), STEADY) : LASTING;
}

/** A server that runs on under another name is still the one that it was, whether it is meant or has taken the place. */
function follow(watched: Watched, { before, now }: Renamed) {
  const { watch } = watched;
  const owner = ownerOf(now);
  if (owner && isMeant(before, watch.owners) && !isMeant(now, watch.owners)) {
    watch.owners = [...watch.owners, owner].slice(-MOST_OWNERS);
  }
  const renamed = (state: WatchState): WatchState => {
    return isSame(state, { is: "taken", by: nameOf(before) }) ? { is: "taken", by: nameOf(now) } : state;
  };
  watch.told = renamed(watch.told);
  watched.now = renamed(watched.now);
}

/** Nothing if somebody listens who may be the container that is meant, but Docker has not said so yet. */
function stateOf({ owners }: Watch, servers: readonly Sight[]): WatchState | undefined {
  if (servers.some((server) => isMeant(server, owners))) return { is: "up" };
  const isContainer = owners.some(({ kind }) => kind === "compose" || kind === "container");
  if (isContainer && servers.some((server) => isNameless(server) && server.container === undefined)) return undefined;
  return servers.length ? { is: "taken", by: nameOf(servers[0]) } : { is: "down" };
}

/** A project's server can be another process, or another framework, than the one that was watched first. */
function isMeant(server: Sight, owners: readonly Owner[]) {
  const its = ownerOf(server);
  return !owners.length || owners.some(({ kind, name, project }) => its?.kind === kind && its.name === name && its.project === project);
}

function ownerOf(server: Sight): Owner | undefined {
  const { row, container } = server;
  if (isNameless(server)) return undefined;
  if (container) return container.project ? { kind: "compose", name: container.project } : { kind: "container", name: container.name };
  if (!row.project_root) return { kind: "program", name: row.process };
  return { kind: "folder", name: row.project_root, project: row.project || undefined };
}

/** Whether a message would say the same of both. */
function isSame(a: WatchState, b: WatchState) {
  return a.is === b.is && (a.is !== "taken" || b.is !== "taken" || shortName(a.by) === shortName(b.by));
}

/** One message for all of these. */
export function reportText(reports: readonly Report[]) {
  if (reports.length === 1) return singleText(reports[0]);
  const groups = Object.entries({ down: "Stopped", taken: "Replaced", up: "Back" }).flatMap(([is, word]) => {
    const names = reports.filter(({ now }) => now.is === is).map(({ watch: { port, name }, before, now }) => {
      const who = now.is !== "up" && before.is === "taken" ? otherName(before.by, name) : shortName(name);
      return `${who} (${port})${now.is === "taken" ? ` by ${otherName(now.by, name)}` : ""}`;
    });
    return names.length ? `${word}: ${listed(names)}.` : [];
  });
  const isUnseen = reports.every(({ unseen }) => unseen);
  return `${reports.length} watched ports changed${isUnseen ? UNSEEN : ""}. ${groups.join(" ")}`;
}

function singleText({ watch: { port, name }, before, now, at, unseen }: Report) {
  const where = `port ${port}${unseen ? UNSEEN : ` at ${clockLabel(at)}`}`;
  if (now.is === "up") return `${shortName(name)} came back to ${where}.`;
  const by = now.is === "taken" && otherName(now.by, name, "Another");
  if (by && before.is !== "up") return `${by} started listening on ${where}, in place of ${shortName(name, "the server")}.`;
  const who = before.is === "taken" ? otherName(before.by, name, "Another") : shortName(name);
  return `${who} stopped listening on ${where}.${by ? ` ${by} listens there now.` : ""}`;
}

/** A project says more than its framework. A container has a name of its own. */
export function shortName({ project, program, container }: ServerName, unknown = "The server") {
  return container ?? project ?? program ?? unknown;
}

/** The short name of somebody else at the port of `known`, who can have the same one. */
function otherName(other: ServerName, known: ServerName, another = "another") {
  const name = shortName(other, "");
  if (!name) return `${another} program`;
  return name === shortName(known) ? `${another} ${name}` : name;
}

/** What a list says of the port of this server. */
export function stateLabel(now: WatchState, name: ServerName) {
  if (now.is === "taken") return `Now ${otherLabel(now.by, name)}`;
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
    const { port, name, owners, told } = partsOf(entry);
    const isPort = typeof port === "number" && Number.isInteger(port) && port > 0 && port <= 65535;
    const state = readState(told);
    if (!isPort || !state || !Array.isArray(owners)) return [];
    const known = owners.flatMap((owner: unknown) => readOwner(owner) ?? []);
    return known.length === owners.length ? [{ port, name: readName(name), owners: known, told: state }] : [];
  });
}

function readName(value: unknown) {
  const { project, program, container } = partsOf(value);
  return serverName({ project, program, container });
}

function readOwner(value: unknown): Owner | undefined {
  const { kind, name, project } = partsOf(value);
  const known = OWNERS.find((owner) => owner === kind);
  if (!known || typeof name !== "string" || !name) return undefined;
  return project === undefined || typeof project === "string" ? { kind: known, name, project } : undefined;
}

function readState(value: unknown): WatchState | undefined {
  const { is, by } = partsOf(value);
  if (is === "up" || is === "down") return { is };
  return is === "taken" ? { is, by: readName(by) } : undefined;
}

function partsOf(value: unknown) {
  return (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
}
