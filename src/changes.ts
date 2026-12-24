// What changed at the ports of this computer from one frame of the scanner to the next. The log, the watches and the
// chimes all go by this. Nothing here touches VS Code or the page.
import { containersAt, mayBeContainer, type DockerContainer } from "./docker";
import { groupRows, type Snapshot, type SocketRow } from "./listeners";
import { projectName } from "./rows";
import { plainText } from "./text";

/** A server that is back this soon was restarted, and what is learnt this soon about a new one belongs to its arrival. */
const SOON = 10_000;
/** Restarts that follow each other this closely are one entry. */
const IN_A_ROW = 60_000;
/** The scanner never pauses for this long, so meanwhile nobody looked. */
const UNSEEN = 15_000;
/** Systems tell the start of a process to the second. */
const SAME_START = 3000;

/** What people call a server. Each part is one short line, and none comes from a command line or an address. */
export interface ServerName {
  project?: string;
  /** Its framework, or else its process. */
  program?: string;
  container?: string;
}

export interface Uptime {
  ms: number;
  /** Set if nobody saw it come or go, so that it may have been longer. */
  atLeast: boolean;
}

/** One entry of the log. */
export interface Change {
  /** An entry that is told again under the same number has been put right. */
  id: number;
  kind: "started" | "stopped" | "restarted" | "replaced";
  port: number;
  server: ServerName;
  /** Who had the port before. */
  previous?: ServerName;
  /** When it was seen, in Unix milliseconds. */
  at: number;
  /** Set if it happened at some time since then, or several times. */
  from?: number;
  /** How long the one that went had been up, or the first one of several restarts. */
  up?: Uptime;
  restarts?: number;
}

export interface Chime {
  port: number;
  opening: boolean;
}

/** One look at all ports. Both clocks count milliseconds. */
export interface Look {
  /** The scanner's clock, which people read and may set. */
  ts: number;
  /** How long the computer is up. This counts sleep, and no change of a clock moves it. */
  uptime: number;
  /** The time of the look before, if that was so long ago that nobody was looking. */
  from?: number;
}

/** What is new at one look. */
export interface News {
  look: Look;
  changes: Change[];
  chimes: Chime[];
  /** Whether somebody new may be a container, whose name only Docker knows. */
  mayHaveContainer: boolean;
}

/** What the rows of one frame tell about a server. */
export interface Sight {
  /** The row that says most. */
  row: SocketRow;
  container?: DockerContainer;
  /** When each of its processes started, by number. An engine's process is not the container's own. */
  processes: Map<number, number | undefined>;
  addresses: Set<string>;
}

interface Server extends Sight {
  /** By the computer's uptime: when it came, as far as anybody can tell, and when it was first and last seen. */
  since: number;
  first: number;
  last: number;
  mayBeOlder: boolean;
  /** How far the scanner's clock was ahead of the uptime when the starts of its processes were read. */
  offset: number;
  /** Its entry in the log, unless it was there from the beginning. */
  came?: Arrival;
  /** The first look that missed it. With an `id` that is told, and it can only come back. */
  gone?: Look & { id?: number };
}

interface Arrival {
  id: number;
  at: number;
  from?: number;
  /** Whom it follows at this port. */
  before?: Sight;
  up?: Uptime;
  restarts: number;
}

/** Compares frames. It keeps what it knows while no scanner runs. */
export class Changes {
  /** Who listens or has just gone, by protocol and port. */
  private readonly ports = new Map<string, Server[]>();
  private frame: Snapshot | undefined;
  private last: Look | undefined;
  private looks = 0;
  private entries = 0;

  /**
   * What is new since the last frame, or nothing if this is the same one: it is published again when somebody marks a
   * row of it. `uptime` is that of the computer, in milliseconds.
   */
  next(frame: Snapshot, containers: readonly DockerContainer[], uptime: number): News | undefined {
    if (frame === this.frame) return undefined;
    const { last } = this;
    const { ts } = frame;
    // Only time that both clocks have counted is a gap. One alone may have been set.
    const isGap = last && Math.min(ts - last.ts, uptime - last.uptime) > UNSEEN;
    const news: News = {
      look: { ts, uptime, ...(isGap && { from: last.ts }) }, changes: [], chimes: [], mayHaveContainer: false
    };
    const seen = serversIn(frame.conns, containers);
    for (const port of new Set([...this.ports.keys(), ...seen.keys()])) {
      const servers = this.compare(this.ports.get(port) ?? [], seen.get(port) ?? [], news);
      if (servers.length) this.ports.set(port, servers);
      else this.ports.delete(port);
    }
    this.frame = frame;
    this.last = news.look;
    this.looks++;
    return news;
  }

  /** Who listens at a TCP port. A server that only one frame has missed still counts. */
  serversAt(port: number): readonly Sight[] {
    return this.ports.get(`TCP ${port}`)?.filter(({ gone }) => gone?.id === undefined) ?? [];
  }

  /** After this, whatever comes next has an entry of its own. */
  forget() {
    for (const [port, servers] of this.ports) {
      this.ports.set(port, servers.filter(({ gone }) => gone?.id === undefined).map(({ came, ...server }) => server));
    }
  }

  /** Finds out for one port who of the servers before is who now. */
  private compare(before: Server[], seen: Sight[], news: News): Server[] {
    const { look } = news;
    const old = before.filter(({ gone }) => gone?.id === undefined || look.uptime - gone.uptime <= SOON);
    const now: Server[] = [];
    let strangers = seen;
    const match = (fits: (server: Server, sight: Sight) => boolean, meet: (server: Server, sight: Sight) => Server) => {
      strangers = strangers.filter((sight) => {
        const known = old.find((server) => fits(server, sight));
        if (!known) return true;
        old.splice(old.indexOf(known), 1);
        now.push(meet(known, sight));
        return false;
      });
    };
    const follow = (server: Server, sight: Sight) => this.arrive(sight, news, server);
    match((server, sight) => goesOn(server, sight, look), (server, sight) => goOn(server, sight, news));
    match(sameOwner, follow);
    match(() => true, follow);
    for (const sight of strangers) now.push(this.arrive(sight, news));
    for (const server of old) this.miss(server, news);
    return [...now, ...old];
  }

  /** Meets a server for the first time, after `before` if that has gone. */
  private arrive(sight: Sight, news: News, before?: Server): Server {
    const { ts, uptime, from } = news.look;
    const { last } = this;
    // The first frame tells what was there before, and it can miss some of it.
    const wasThere = !last || (!before && this.looks === 1 && from === undefined && !startedSince(sight, news.look, last));
    const earliest = wasThere ? 0 : from === undefined ? uptime : last.uptime;
    const starts = [...sight.processes.values()]
      .map((start = NaN) => start - ts + uptime).filter((start) => start >= earliest && start <= uptime);
    const isSeen = !wasThere && from === undefined;
    const server: Server = {
      ...sight, first: uptime, last: uptime, offset: ts - uptime,
      since: isSeen || !starts.length ? uptime : Math.min(...starts), mayBeOlder: !isSeen && !starts.length
    };
    if (mayBeContainer(sight.row)) news.mayHaveContainer = true;
    if (wasThere) return server;

    const since = before?.gone?.from ?? from;
    server.came = before && sameOwner(before, sight) && isRepeating(before, news.look)
      ? { ...before.came, from: before.came.from ?? before.came.at, at: ts, restarts: before.came.restarts + 1 }
      : {
        id: before?.gone?.id ?? this.entries++, at: ts, ...(since !== undefined && { from: since }),
        ...(before && { before: sightOf(before), up: upOf(before, news.look) }), restarts: 1
      };
    tell(news, server, arrivalOf(server, server.came));
    // A port that was never seen closed does not open.
    if (from === undefined && (!before || before.gone?.id !== undefined)) news.chimes.push({ port: sight.row.port, opening: true });
    return server;
  }

  /** One frame can miss a server that is still there, so only the second one tells. */
  private miss(server: Server, news: News) {
    const { gone, row: { port } } = server;
    if (!gone) server.gone = { ...news.look };
    if (!gone || gone.id !== undefined) return;
    const { from, ts: at } = gone;
    const entry = { kind: "stopped", port, server: nameOf(server) } as const;
    if (isRepeating(server, gone)) {
      const { id, up, restarts, ...came } = server.came;
      gone.id = id;
      tell(news, server, { id, ...entry, at, from: came.from ?? came.at, up, restarts });
    } else {
      gone.id = this.entries++;
      tell(news, server, { id: gone.id, ...entry, at, ...(from !== undefined && { from }), up: upOf(server, gone) });
    }
    if (from === undefined) news.chimes.push({ port, opening: false });
  }
}

/** Programs open UDP ports all the time, which would leave no room for anything else. */
function tell({ changes }: News, { row }: Sight, entry: Change) {
  if (row.proto === "TCP") changes.push(entry);
}

/** The servers in the rows of one scan, by protocol and port. Docker's list names the containers among them. */
export function serversIn(rows: readonly SocketRow[], containers: readonly DockerContainer[]) {
  const published = containersAt(rows, containers);
  const listening = groupRows(rows.filter(({ state }) => state === "LISTEN"), ({ proto, port }) => `${proto} ${port}`);
  return new Map([...listening].map(([port, neighbours]) => {
    return [port, serversOf(neighbours.map((row) => sightOfRow(row, published.get(row)?.container)))];
  }));
}

/** The server that one of these rows belongs to. */
export function serverOf(row: SocketRow, rows: readonly SocketRow[], containers: readonly DockerContainer[]) {
  return serversIn(rows, containers).get(`${row.proto} ${row.port}`)?.find((server) => sharesAddress(server, sightOfRow(row)));
}

function sightOfRow(row: SocketRow, container?: DockerContainer): Sight {
  const { pid, ipv6, local, started_at, container_engine } = row;
  return {
    row, container, addresses: new Set([`${ipv6} ${local}`]),
    processes: new Map(pid === null || container_engine ? [] : [[pid, started_at]])
  };
}

/** The rows of one port are one server if they share a process, an address or an owner. */
function serversOf(sights: Sight[]) {
  let servers: Sight[] = [];
  for (const sight of sights) {
    const isKin = (other: Sight) => sharesProcess(other, sight) || sharesAddress(other, sight) || sameOwner(other, sight);
    servers = [...servers.filter((other) => !isKin(other)), join([...servers.filter(isKin), sight])];
  }
  return servers;
}

function join(sights: Sight[]): Sight {
  const [{ row, container }] = [...sights].sort((a, b) =>
    Number(!a.container) - Number(!b.container)
    || Number(!a.row.framework) - Number(!b.row.framework)
    || (a.row.pid ?? 0) - (b.row.pid ?? 0));
  return {
    row, container,
    processes: new Map(sights.flatMap(({ processes }) => [...processes])),
    addresses: new Set(sights.flatMap(({ addresses }) => [...addresses]))
  };
}

function sightOf({ row, container, processes, addresses }: Sight): Sight {
  return { row, container, processes, addresses };
}

/** Whether this may be a container that Docker has not named, or a server whose owner the system does not tell. */
export function isNameless({ row, container }: Sight) {
  return mayBeContainer(row) && !container;
}

function isUnread({ row, container }: Sight) {
  return row.pid === null && !container;
}

function sharesProcess(a: Sight, b: Sight) {
  return [...a.processes.keys()].some((pid) => b.processes.has(pid));
}

function sharesAddress(a: Sight, b: Sight) {
  return [...a.addresses].some((address) => b.addresses.has(address));
}

/** Whether two sights show the same server, whichever process answers for it. */
function sameOwner(a: Sight, b: Sight) {
  if (a.container && b.container) return a.container.name === b.container.name;
  if (mayBeContainer(a.row) || mayBeContainer(b.row)) return mayBeContainer(a.row) && mayBeContainer(b.row);
  const [one, other] = [a.row, b.row];
  if (one.framework && other.framework && one.framework !== other.framework) return false;
  return one.project_root || other.project_root ? one.project_root === other.project_root : one.process === other.process;
}

/** Whether a server simply goes on, as far as anybody can tell. */
function goesOn(server: Server, sight: Sight, look: Look) {
  if (server.gone?.id !== undefined) return false;
  if (isSameProcess(server, sight, look)) return true;
  const isNew = !server.gone && look.uptime - server.first <= SOON;
  // Linux cannot always read whose socket it is, above all while its process begins or ends.
  if (isUnread(sight) || (isUnread(server) && isNew)) return sharesAddress(server, sight);
  // Docker's list can be some seconds old, and then its next one puts the name right.
  if (mayBeContainer(sight.row)) return sameOwner(server, sight) || (isNew && Boolean(server.container && sight.container));
  return sameOwner(server, sight) && wasAlreadyUp(sight, server, look);
}

/** What cannot be told now is still what it was. What was learnt about a new server puts its entry right. */
function goOn(server: Server, sight: Sight, news: News): Server {
  const { ts, uptime } = news.look;
  const known = isNameless(sight) ? { addresses: sight.addresses } : { ...sight, offset: ts - uptime };
  const now: Server = { ...server, ...known, last: uptime, gone: undefined };
  if (server.came && uptime - server.first <= SOON) {
    const entry = arrivalOf(now, server.came);
    if (JSON.stringify(entry) !== JSON.stringify(arrivalOf(server, server.came))) tell(news, now, entry);
  }
  return now;
}

/** A number can be given out again. Linux moves the start of a process along with its clock, and macOS does not. */
function isSameProcess(server: Server, { processes }: Sight, { ts, uptime }: Look) {
  const isNear = (a: number, b: number) => Math.abs(a - b) <= SAME_START;
  return [...processes].some(([pid, start]) => {
    if (!server.processes.has(pid)) return false;
    const before = server.processes.get(pid);
    return !start || !before || isNear(start, before) || isNear(start - ts + uptime, before - server.offset);
  });
}

/** One of several processes that share a socket can end, and then another one speaks for the server. */
function wasAlreadyUp({ processes }: Sight, server: Server, { ts, uptime }: Look) {
  return [...processes.values()].some((start = NaN) => start - ts + uptime < server.last - SAME_START);
}

function startedSince({ processes }: Sight, { ts, uptime }: Look, last: Look) {
  return [...processes.values()].some((start = NaN) => start - ts + uptime > last.uptime - SAME_START);
}

/** Whether it had only just been restarted when it went, so that its entry goes on. */
function isRepeating(server: Server, { uptime }: Look): server is Server & { came: Arrival } {
  const { came, first, gone } = server;
  return came?.before !== undefined && sameOwner(came.before, server) && (gone?.uptime ?? uptime) - first < IN_A_ROW;
}

/** How long it had been up when it went, and at least until it was last seen. */
function upOf({ since, mayBeOlder, last, gone }: Server, look: Look): Uptime {
  const { uptime, from } = gone ?? look;
  const isSeen = from === undefined;
  return { ms: Math.max(0, (isSeen ? uptime : last) - since), atLeast: mayBeOlder || !isSeen };
}

function arrivalOf(sight: Sight, { id, at, from, before, up, restarts }: Arrival): Change {
  const entry = { id, port: sight.row.port, server: nameOf(sight), at, ...(from !== undefined && { from }) };
  if (!before) return { ...entry, kind: "started" };
  if (sameOwner(before, sight)) return { ...entry, kind: "restarted", up, restarts };
  return { ...entry, kind: "replaced", previous: nameOf(before), up };
}

/** Only these parts of a row ever get into an entry. */
export function nameOf({ row, container }: Sight): ServerName {
  if (container) return serverName({ project: container.project, container: container.name });
  return serverName({ project: projectName(row), program: [row.framework, row.process].find((name) => name && name !== "?") });
}

/** The parts that say anything, each as one short line. */
export function serverName(parts: Partial<Record<keyof ServerName, unknown>>): ServerName {
  return Object.fromEntries(Object.entries(parts).map(([part, text]) => [part, plainText(text)]).filter(([, text]) => text));
}
