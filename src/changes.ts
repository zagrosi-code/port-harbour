// What changed at the ports of this computer from one frame of the scanner to the next. The log, the watches and the
// chimes all go by this. Nothing here touches VS Code or the page.
import { mayBeContainer } from "./docker";
import { nameOf, sameOwner, serversIn, sightOf, type ServerName, type Sight } from "./identity";
import type { Snapshot } from "./listeners";
import {
  SOON, UNSEEN, apart, endOf, goesOn, isNew, isRepeating, isSameProcess, isUnclear, isUntold, said, startOf, startedSince, upOf,
  type Arrival, type Listing, type Look, type Server, type Uptime
} from "./recognition";

/** For this long Docker is asked at every look who somebody is, and after that once in a while. */
const ASKED_OFTEN = 20_000;
const ASKED_AGAIN = 60_000;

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

  /** Whether somebody has looked just now. Until then nobody knows who listens. */
  isCurrent(uptime: number) {
    return this.last !== undefined && uptime - this.last.uptime <= UNSEEN;
  }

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
  serversAt(port: number): readonly Server[] {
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

function arrivalOf(sight: Sight, { id, at, from, before, up, restarts }: Arrival): Change {
  const entry = { id, port: sight.row.port, server: nameOf(sight), at, ...(from !== undefined && { from }) };
  if (!before) return { ...entry, kind: "started" };
  if (sameOwner(before, sight)) return { ...entry, kind: "restarted", up, restarts };
  return { ...entry, kind: "replaced", previous: nameOf(before), up };
}
