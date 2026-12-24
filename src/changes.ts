// What changed at the ports of this computer from one frame of the scanner to the next. The log, the watches and the
// chimes all go by this. Nothing here touches VS Code or the page.
import { containersAt, mayBeContainer, type DockerContainer } from "./docker";
import { groupRows, isListener, type Snapshot, type SocketRow } from "./listeners";
import { projectName } from "./rows";
import { plainText } from "./text";

/**
 * A server that is back this soon was restarted. What is learnt this soon about a new one belongs to its arrival, and for
 * this long one that cannot be recognised is still the same.
 */
const SOON = 10_000;
/** Restarts that follow each other this closely are one entry. */
const IN_A_ROW = 60_000;
/** For this long Docker is asked at every look who somebody is, and after that once in a while. */
const ASKED_OFTEN = 20_000;
const ASKED_AGAIN = 60_000;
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

interface Uptime {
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

/** What Docker listed last. */
export interface Listing {
  containers: readonly DockerContainer[];
  /** When it was asked, by the computer's uptime. */
  asked: number;
  /** Where the engine is that the docker command talks to. */
  engine?: string;
}

/** One look at all ports. Both clocks count milliseconds. */
export interface Look {
  /** The scanner's clock, which people read and may set. */
  ts: number;
  /** How long the computer is up. This counts sleep, and no change of a clock moves it. */
  uptime: number;
  /** The time of the look before, if that was so long ago that nobody was looking. */
  from?: number;
  /** Missing if Docker has not answered lately. */
  listing?: Listing;
}

/** A server that runs on under another name, as after its project got one. */
export interface Renamed {
  before: Sight;
  now: Sight;
}

/** What is new at one look. */
export interface News {
  look: Look;
  changes: Change[];
  chimes: Chime[];
  renamed: Renamed[];
  /** Whether it is time to ask Docker who somebody is. */
  asksDocker: boolean;
}

/** What the rows of one frame tell about a server. */
export interface Sight {
  /** The row that says most. */
  row: SocketRow;
  /** The container that Docker lists here, or `null` if it lists none. Missing as long as it has not told. */
  container?: DockerContainer | null;
  /** When each of its processes started, by number. An engine's process is not the container's own. */
  processes: Map<number, number | undefined>;
  addresses: Set<string>;
}

interface Server extends Sight {
  /** By the computer's uptime: when it came, as far as anybody can tell, and when it was first seen and last recognised. */
  since: number;
  first: number;
  last: number;
  mayBeOlder: boolean;
  /** Whether Docker has said since it came who it is. Until then the name of a container is a guess, from an older list. */
  isTold: boolean;
  /** Which engine did. */
  engine?: string;
  /** Its entry in the log, unless it was there from the beginning. */
  came?: Arrival;
  /** The first look that missed it. With an `id` that is told, and it can only come back. */
  gone?: Look & { id?: number };
  /** The first look since `last` that could not tell whether it is still this one. */
  doubt?: Look;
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
  /** When Docker was last to be asked, by the computer's uptime. */
  private asked = 0;

  /**
   * What is new since the last frame, or nothing if this is the same one: it is published again when somebody marks a
   * row of it. `listing` is missing if Docker has not answered lately. `uptime` is that of the computer, in milliseconds.
   */
  next(frame: Snapshot, listing: Listing | undefined, uptime: number): News | undefined {
    if (frame === this.frame) return undefined;
    const { last } = this;
    const { ts } = frame;
    // Only time that both clocks have counted is a gap. One alone may have been set.
    const isGap = last && Math.min(ts - last.ts, uptime - last.uptime) > UNSEEN;
    const news: News = {
      look: { ts, uptime, listing, ...(isGap && { from: last.ts }) }, changes: [], chimes: [], renamed: [], asksDocker: false
    };
    const seen = serversIn(frame.conns, listing?.containers);
    for (const port of new Set([...this.ports.keys(), ...seen.keys()])) {
      const servers = this.compare(this.ports.get(port) ?? [], seen.get(port) ?? [], news);
      if (servers.length) this.ports.set(port, servers);
      else this.ports.delete(port);
    }
    news.asksDocker = this.isTimeToAsk(uptime);
    if (news.asksDocker) this.asked = uptime;
    this.frame = frame;
    this.last = news.look;
    this.looks++;
    return news;
  }

  /** Whether somebody listens whom Docker may know, and it has not told lately. */
  private isTimeToAsk(uptime: number) {
    const unclear = [...this.ports.values()].flat().filter(isUnclear);
    return unclear.some(({ first, doubt }) => uptime - (doubt?.uptime ?? first) <= ASKED_OFTEN)
      || (unclear.length > 0 && uptime - this.asked >= ASKED_AGAIN);
  }

  /** Who listens at a TCP port. A server that only one frame has missed still counts, and a name that is a guess does not. */
  serversAt(port: number): readonly Sight[] {
    const here = this.ports.get(`TCP ${port}`)?.filter(({ gone }) => gone?.id === undefined) ?? [];
    return here.map((server) => (server.isTold ? server : { ...server, container: undefined }));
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
    let strangers = seen.flatMap((sight) => apart(sight, old));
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
    const { look } = news;
    const { last } = this;
    const { came, gone } = before ?? {};
    // One frame can miss a server. What the first one missed was there before, and what one after a gap missed came during it.
    const missed = before || !last || startedSince(sight, look, last) ? undefined : last;
    const wasThere = !last || (missed !== undefined && this.looks === 1 && look.from === undefined);
    const { ts: at, uptime, from = missed?.from } = before && !gone ? endOf(before, sight, look) : look;
    // After a time in which nobody looked, one frame without it does not prove that it was not there yet.
    const isSeen = !wasThere && from === undefined && (gone?.from === undefined || gone.id !== undefined);
    const start = startOf(sight, look);
    const isKnown = start >= (wasThere ? 0 : before?.last ?? last.uptime) && start <= look.uptime;
    const isBack = before !== undefined && sameOwner(before, sight);
    const server: Server = {
      ...sight, container: sight.container ?? (isBack ? before.container : undefined), isTold: false,
      first: look.uptime, last: look.uptime,
      since: isSeen ? uptime : isKnown ? start : look.uptime, mayBeOlder: !isSeen && !isKnown
    };
    if (wasThere) return server;

    if (isBack && isRepeating(before, look)) {
      server.came = { ...before.came, from: before.came.from ?? before.came.at, at, restarts: before.came.restarts + 1 };
    } else {
      // Where its end was told in the entry about its restarts, that one gets its own words back.
      const isShared = came && came.id === gone?.id;
      if (before && isShared) tell(news, before, arrivalOf(before, came));
      const since = gone?.from ?? from;
      server.came = {
        id: (isShared ? undefined : gone?.id) ?? this.entries++, at, ...(since !== undefined && { from: since }),
        ...(before && { before: sightOf(before), up: upOf(before, gone ?? { ts: at, uptime }) }), restarts: 1
      };
    }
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
export function serversIn(rows: readonly SocketRow[], containers: readonly DockerContainer[] = []) {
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

/** The rows of one port are one server if they share an address or an owner. */
function serversOf(sights: Sight[]) {
  let servers: Sight[] = [];
  for (const sight of sights) {
    const isKin = (other: Sight) => sharesAddress(other, sight) || sameOwner(other, sight);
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

/** Without a name, several containers at one port look like one. Those that were known go on, each at its addresses. */
function apart(sight: Sight, old: readonly Server[]): Sight[] {
  const known = isNameless(sight) ? old.filter((server) => server.gone?.id === undefined && sharesAddress(server, sight)) : [];
  return known.length > 1 ? known.map(({ addresses }) => ({ ...sight, addresses })) : [sight];
}

function sharesAddress(a: Sight, b: Sight) {
  return [...a.addresses].some((address) => b.addresses.has(address));
}

/**
 * Whether two sights show the same server, as far as anybody can tell and whichever process answers for it. One repository
 * can hold several apps, and all of them have its folder.
 */
function sameOwner(a: Sight, b: Sight) {
  const [one, other] = [a.row, b.row];
  if (mayBeContainer(one) !== mayBeContainer(other)) return false;
  if (mayBeContainer(one)) return a.container === undefined || b.container === undefined || a.container?.name === b.container?.name;
  if (one.framework && other.framework && one.framework !== other.framework) return false;
  if (!one.project_root && !other.project_root) return one.process === other.process;
  return one.project_root === other.project_root && one.project === other.project;
}

/** Whether a server simply goes on, as far as anybody can tell. */
function goesOn(server: Server, sight: Sight, look: Look) {
  const { row, container, gone, doubt } = server;
  if (gone?.id !== undefined) return false;
  if (isSameProcess(server, sight)) return true;
  const isHere = sharesAddress(server, sight);
  const who = said(server, sight, look);
  if (mayBeContainer(row) && mayBeContainer(sight.row)) {
    if (who && container && (who.id === container.id || who.name === container.name)) return true;
    return isHere && (who === undefined || who === container || isUntold(server, look));
  }
  // Linux cannot always read whose socket it is, above all while its process begins or ends. Who stays unread is another.
  if (sight.row.pid === null) return isHere && !who && (!doubt || look.uptime - doubt.uptime <= SOON);
  if (row.pid === null) return isHere && !gone && isUntold(server, look) && isNew(server, look);
  return sameOwner(server, sight) && wasAlreadyUp(sight, server, look);
}

/** What cannot be told now is still what it was. What was learnt about a new server puts its entry right. */
function goOn(server: Server, sight: Sight, news: News): Server {
  const { look } = news;
  const { container = sight.container } = server;
  const who = said(server, sight, look);
  const isTold = who !== undefined || !mayBeContainer(sight.row);
  const isOpen = isUntold(server, look);
  const now: Server = isTold || isOpen
    ? {
      ...server, ...sight, ...(isTold ? { container: who, isTold, engine: look.listing?.engine } : { container }),
      last: look.uptime, doubt: undefined, gone: undefined
    }
    : { ...server, isTold: true, doubt: server.doubt ?? (look.from === undefined ? server.gone : undefined) ?? look, gone: undefined };
  if (server.came && (isOpen || isNew(server, look))) {
    const entry = arrivalOf(now, server.came);
    if (JSON.stringify(entry) !== JSON.stringify(arrivalOf(server, server.came))) tell(news, now, entry);
  }
  const isSame = isSameProcess(server, sight) || (who && who.id === server.container?.id);
  if (isSame && !sameOwner(server, now)) news.renamed.push({ before: server, now });
  return now;
}

/** Whom Docker lists where a server is now: a container, `null` for nobody, or nothing if it cannot tell. */
function said(server: Server, sight: Sight, { listing }: Look): DockerContainer | null | undefined {
  const { row, container, isTold, engine, first, last, gone, doubt = gone } = server;
  if (!listing || !mayBeContainer(sight.row)) return undefined;
  // An older list tells who was here before. Some systems count whole seconds, so the one of its arrival is too old as well.
  if (doubt ? listing.asked < doubt.uptime : listing.asked <= (mayBeContainer(row) ? first : last)) return undefined;
  // A program that is no container is not on the list, whoever else is.
  if (sight.container || !mayBeContainer(row)) return sight.container;
  const { asked, containers } = listing;
  // A port can be open before Docker lists it. Several can be listed at one, as those of a Podman pod are.
  if (asked - first < SOON || containers.some((one) => containersAt([sight.row], [one]).size)) return undefined;
  // The docker command can talk to another engine by now, while the container runs on.
  if (isTold && container && listing.engine !== engine && !containers.some(({ id }) => id === container.id)) return undefined;
  return null;
}

/** Whether Docker can still tell who this has been from the beginning. What one engine leaves out another one can run. */
function isUntold({ row, container, isTold, engine }: Server, { from, listing }: Look) {
  if (isTold) return container === null && listing !== undefined && listing.engine !== engine;
  // After a time in which nobody looked, another name is another container.
  return mayBeContainer(row) && (!container || from === undefined);
}

/** Whether Docker could tell who listens here now. */
function isUnclear({ row, isTold, gone, doubt }: Server) {
  return isListener(row) && !gone && (doubt !== undefined || (mayBeContainer(row) && !isTold));
}

/** What the very next look learns about a new server belongs to its arrival, and so does all that is learnt within seconds. */
function isNew({ first, last }: Server, { uptime, from }: Look) {
  return uptime - first <= SOON || (last === first && from === undefined);
}

/** The look at which this server gave way to another, or since when it may have. */
function endOf({ row, doubt }: Server, sight: Sight, look: Look): Look {
  const wasContainer = mayBeContainer(row);
  // One container without a name looks like another, and anybody else does not.
  if (!doubt || (wasContainer && !mayBeContainer(sight.row))) return look;
  // An owner that can no longer be read shows the change at once, and a name that comes later does not.
  const isMoment = wasContainer ? look.uptime - doubt.uptime <= SOON : look.from === undefined;
  return isMoment ? doubt : { ...look, from: doubt.from ?? doubt.ts };
}

/** By the computer's uptime. An engine's row tells no start, for it is not that of the container. */
function startOf({ row: { pid }, processes }: Sight, { ts, uptime }: Look) {
  return ((pid !== null && processes.get(pid)) || NaN) - ts + uptime;
}

/** The system can give a number out again. */
function isSameProcess(server: Server, { processes }: Sight) {
  return [...processes].some(([pid, start]) => {
    if (!server.processes.has(pid)) return false;
    const before = server.processes.get(pid);
    return !start || !before || Math.abs(start - before) <= SAME_START;
  });
}

/**
 * One of several processes that share a socket can end, and then another one speaks for the server. This also holds when
 * the clock is set, for Linux moves the start of a process along with it, and macOS does not.
 */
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

/** How long it had been up when it went, and at least until it was last recognised. */
function upOf({ since, mayBeOlder, last }: Server, { uptime }: Look): Uptime {
  const isSeen = uptime - last <= UNSEEN;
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
