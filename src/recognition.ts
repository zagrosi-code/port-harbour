// Whether a server is still the one of the look before, and since when it may not have been. Nothing here touches VS Code
// or the page.
import { containersAt, mayBeContainer, type DockerContainer } from "./docker";
import { isNameless, sameOwner, sharesAddress, type Sight } from "./identity";
import { isListener } from "./listeners";

/**
 * A server that is back this soon was restarted. What is learnt this soon about a new one belongs to its arrival, and for
 * this long one that cannot be recognised is still the same.
 */
export const SOON = 10_000;
/** Restarts that follow each other this closely are one entry. */
const IN_A_ROW = 60_000;
/** The scanner never pauses for this long, so meanwhile nobody looked. */
export const UNSEEN = 15_000;
/** Systems tell the start of a process to the second. */
const SAME_START = 3000;

export interface Uptime {
  ms: number;
  /** Set if nobody saw it come or go, so that it may have been longer. */
  atLeast: boolean;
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

export interface Server extends Sight {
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

export interface Arrival {
  id: number;
  at: number;
  from?: number;
  /** Whom it follows at this port. */
  before?: Sight;
  up?: Uptime;
  restarts: number;
}

/** Without a name, several containers at one port look like one. Those that were known go on, each at its addresses. */
export function apart(sight: Sight, old: readonly Server[]): Sight[] {
  const known = isNameless(sight) ? old.filter((server) => server.gone?.id === undefined && sharesAddress(server, sight)) : [];
  return known.length > 1 ? known.map(({ addresses }) => ({ ...sight, addresses })) : [sight];
}

/** Whether a server simply goes on, as far as anybody can tell. */
export function goesOn(server: Server, sight: Sight, look: Look) {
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

/** Whom Docker lists where a server is now: a container, `null` for nobody, or nothing if it cannot tell. */
export function said(server: Server, sight: Sight, { listing }: Look): DockerContainer | null | undefined {
  const { row, container, isTold, engine, first, last, gone, doubt = gone } = server;
  if (!listing || !mayBeContainer(sight.row)) return undefined;
  // An older list tells who was here before. Some systems count whole seconds, so the one of its arrival is too old as well.
  const before = mayBeContainer(row) && !isAnotherSocket(server, sight) ? first : last;
  if (doubt ? listing.asked < doubt.uptime : listing.asked <= before) return undefined;
  // A program that is no container is not on the list, whoever else is.
  if (sight.container || !mayBeContainer(row)) return sight.container;
  const { asked, containers } = listing;
  // A port can be open before Docker lists it. Several can be listed at one, as those of a Podman pod are.
  if (asked - first < SOON || containers.some((one) => containersAt([sight.row], [one]).size)) return undefined;
  // The docker command can talk to another engine by now, while the container runs on.
  if (isTold && container && listing.engine !== engine && !containers.some(({ id }) => id === container.id)) return undefined;
  return null;
}

/** Linux numbers its sockets, and the scanner tells the number where it cannot tell the process. A new one is somebody new. */
function isAnotherSocket({ row }: Server, { row: now }: Sight) {
  const isComparable = row.inode !== undefined && now.inode !== undefined && row.local === now.local && row.ipv6 === now.ipv6;
  return isComparable && row.inode !== now.inode;
}

/** Whether Docker can still tell who this has been from the beginning. What one engine leaves out another one can run. */
export function isUntold({ row, container, isTold, engine }: Server, { from, listing }: Look) {
  if (isTold) return container === null && listing !== undefined && listing.engine !== engine;
  // After a time in which nobody looked, another name is another container.
  return mayBeContainer(row) && (!container || from === undefined);
}

/** Whether nobody could tell for so long who this is that it may have given way to another one unseen. */
export function isDoubtful({ doubt, last }: Server, uptime: number) {
  return doubt !== undefined && uptime - last > UNSEEN;
}

/** Whether Docker could tell who listens here now. */
export function isUnclear({ row, isTold, gone, doubt }: Server) {
  return isListener(row) && !gone && (doubt !== undefined || (mayBeContainer(row) && !isTold));
}

/** What the very next look learns about a new server belongs to its arrival, and so does all that is learnt within seconds. */
export function isNew({ first, last }: Server, { uptime, from }: Look) {
  return uptime - first <= SOON || (last === first && from === undefined);
}

/** The look at which this server gave way to another, or since when it may have. */
export function endOf({ row, doubt }: Server, sight: Sight, look: Look): Look {
  const wasContainer = mayBeContainer(row);
  // One container without a name looks like another, and anybody else does not.
  if (!doubt || (wasContainer && !mayBeContainer(sight.row))) return look;
  // An owner that can no longer be read shows the change at once, and a name that comes later does not.
  const isMoment = wasContainer ? look.uptime - doubt.uptime <= SOON : look.from === undefined;
  return isMoment ? doubt : { ...look, from: doubt.from ?? doubt.ts };
}

/** By the computer's uptime. An engine's row tells no start, for it is not that of the container. */
export function startOf({ row: { pid }, processes }: Sight, { ts, uptime }: Look) {
  return ((pid !== null && processes.get(pid)) || NaN) - ts + uptime;
}

/** The system can give a number out again. */
export function isSameProcess(server: Server, { processes }: Sight) {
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

export function startedSince({ processes }: Sight, { ts, uptime }: Look, last: Look) {
  return [...processes.values()].some((start = NaN) => start - ts + uptime > last.uptime - SAME_START);
}

/** Whether it had only just been restarted when it went, so that its entry goes on. */
export function isRepeating(server: Server, { uptime }: Look): server is Server & { came: Arrival } {
  const { came, first, gone } = server;
  return came?.before !== undefined && sameOwner(came.before, server) && (gone?.uptime ?? uptime) - first < IN_A_ROW;
}

/** How long it had been up when it went, and at least until it was last recognised. */
export function upOf({ since, mayBeOlder, last }: Server, { uptime }: Look): Uptime {
  const isSeen = uptime - last <= UNSEEN;
  return { ms: Math.max(0, (isSeen ? uptime : last) - since), atLeast: mayBeOlder || !isSeen };
}
