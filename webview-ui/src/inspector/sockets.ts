import type { Published } from "../../../src/docker";
import type { ExpectedPort } from "../../../src/expected";
import { groupRows, isListener } from "../../../src/listeners";
import { isCalled, reachOf } from "../../../src/reach";
import { folderName } from "../../../src/rows";
import { leftoverRule } from "../../../src/servers";
import { STATE_WORDS } from "../signs";
import { shownOf } from "../state";
import { activityLabel, clientTotal, connKey, keyAt, routeLabel, type Conn, type Snapshot } from "../types";

export const SCOPES = ["All", "Network", "Forwards", "Connected", "Idle", "Leftover"] as const;
export type Scope = (typeof SCOPES)[number];

/** Where a row leads to, or that it was left over. A leftover leads nowhere. */
function noteLabel(row: Conn, published?: Published) {
  return row.leftover ? "Leftover" : routeLabel(row, published);
}

/** What the projects expect at the port of a listener. */
export function expectedHere(conn: Conn, expected: readonly ExpectedPort[]) {
  return isListener(conn) ? expected.filter(({ port }) => port === conn.port) : [];
}

/** The servers that surely are the ones which a project expects, by their key. If several expect the same one, the first name counts. */
export function expectedServers(expected: readonly ExpectedPort[], conns: readonly Conn[]) {
  const servers = new Map<string, ExpectedPort>();
  for (const entry of expected) {
    if (entry.now?.is !== "up") continue;
    const key = keyAt(entry, conns);
    if (!servers.get(key)?.label) servers.set(key, entry);
  }
  return servers;
}

export function filterSockets(
  conns: Conn[], published: Map<Conn, Published>, scope: Scope, query: string, expected: readonly ExpectedPort[] = []
) {
  const servers = expectedServers(expected, conns);
  return conns.filter((c) => {
    const behind = published.get(c);
    const reach = reachOf(c, behind);
    if (scope === "Network" && (!reach || reach === "Localhost")) return false;
    if (scope === "Forwards" && !c.forward) return false;
    if (scope === "Idle" && c.clients !== 0) return false;
    if (scope === "Connected" && !c.clients) return false;
    if (scope === "Leftover" && !c.leftover) return false;
    if (!query || (reach && isCalled(reach, query))) return true;
    const own = servers.get(connKey(c));
    const { state } = shownOf(c, expectedHere(c, expected));
    const fields = [String(c.port), own?.label, own?.folder, c.process, c.proto, c.local, c.project, c.framework, c.project_root,
      behind?.container.name, behind?.container.image, noteLabel(c, behind), activityLabel(c), state && STATE_WORDS[state]];
    return fields.some((field) => field?.toLowerCase().includes(query));
  });
}

const EMPTY: Partial<Record<Scope, string>> = {
  All: "No listening port found. Start a server, and a vessel comes in for it.",
  Network: "No TCP port is known to be open to the network. Servers of other users may be missing, and so may those behind a tunnel that is set up in a file.",
  Forwards: "No forwards detected. In All, select a TCP listener and choose Mark as forward for a port you recognise from VS Code’s Ports view.",
  Leftover: `No leftover servers. ${leftoverRule("longer ago than harbour.leftoverHours says")} Nor can it without an open folder on this computer, or while a drive does not answer.`
};

/** Why the list is empty. There is no snapshot before the first scan, nor while the scanner does not run. */
export function emptyLabel(snapshot: Snapshot | null, scope: Scope, query: string) {
  if (!snapshot) return "No scan to show.";
  return (!query && EMPTY[scope]) || "No matching ports";
}

export function groupSockets(conns: Conn[]) {
  const byRoot = groupRows(conns, ({ project_root }) => project_root || "");
  const other = byRoot.get("");
  byRoot.delete("");
  const countsByName = new Map<string, number>();
  const groups = Array.from(byRoot, ([root, sockets]) => {
    const name = folderName(root);
    countsByName.set(name, (countsByName.get(name) ?? 0) + 1);
    return { root, name, sockets };
  });
  for (const group of groups) {
    if ((countsByName.get(group.name) ?? 0) > 1) group.name = group.root;
  }
  if (other) {
    groups.push({ root: "", name: groups.length ? "Without a project" : "", sockets: other });
  }
  return groups;
}

export type SocketStats = ReturnType<typeof deriveStats>;

export function deriveStats(s: Snapshot | null) {
  if (!s) {
    return {
      total: 0,
      tcp: 0,
      udp: 0,
      listen: 0,
      clients: "?",
      estab: 0,
      ipv6: 0,
      procs: 0,
      topProcs: [] as { name: string; count: number }[]
    };
  }
  const tcp = s.conns.filter((c) => c.proto === "TCP").length;
  const udp = s.conns.filter((c) => c.proto === "UDP").length;
  const listen = s.conns.filter((c) => c.state === "LISTEN").length;
  const estab = s.conns.filter(c => c.state === "ESTABLISHED").length;
  const ipv6 = s.conns.filter((c) => c.ipv6).length;
  const bag = new Map<string, number>();
  for (const c of s.conns) bag.set(c.process, (bag.get(c.process) ?? 0) + 1);
  const topProcs = Array.from(bag.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 5);
  return {
    total: s.conns.length,
    tcp,
    udp,
    listen,
    clients: clientTotal(s.conns),
    estab,
    ipv6,
    procs: bag.size,
    topProcs
  };
}
