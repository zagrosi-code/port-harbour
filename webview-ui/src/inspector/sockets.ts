import type { Published } from "../../../src/docker";
import { groupRows } from "../../../src/listeners";
import { isCalled, reachOf, type Reach } from "../../../src/reach";
import { folderName } from "../../../src/rows";
import { leftoverRule } from "../../../src/servers";
import { activityLabel, clientTotal, routeLabel, type Conn, type Snapshot } from "../types";
import { NEON } from "./colors";

export const SCOPES = ["All", "Network", "Forwards", "Connected", "Idle", "Leftover"] as const;
export type Scope = (typeof SCOPES)[number];

export const REACH_COLORS: Record<Reach, string> = { Localhost: NEON.dim, Network: NEON.orange, Internet: NEON.red };

/** Where a row leads to, or that it was left over. A leftover leads nowhere. */
export function noteLabel(row: Conn, published?: Published) {
  return row.leftover ? "Leftover" : routeLabel(row, published);
}

export function filterSockets(conns: Conn[], published: Map<Conn, Published>, scope: Scope, query: string) {
  return conns.filter((c) => {
    const behind = published.get(c);
    const reach = reachOf(c, behind);
    if (scope === "Network" && (!reach || reach === "Localhost")) return false;
    if (scope === "Forwards" && !c.forward) return false;
    if (scope === "Idle" && c.clients !== 0) return false;
    if (scope === "Connected" && !c.clients) return false;
    if (scope === "Leftover" && !c.leftover) return false;
    if (!query || (reach && isCalled(reach, query))) return true;
    const fields = [String(c.port), c.process, c.proto, c.local, c.project, c.framework, c.project_root,
      behind?.container.name, behind?.container.image, noteLabel(c, behind), activityLabel(c)];
    return fields.some((field) => field?.toLowerCase().includes(query));
  });
}

const EMPTY: Partial<Record<Scope, string>> = {
  Network: "No TCP port is known to be open to the network. Servers of other users may be missing, and so may those behind a tunnel that is set up in a file.",
  Forwards: "No forwards detected. In All, select a TCP listener and choose Mark as forward for a port you recognise from VS Code’s Ports view.",
  Leftover: `No leftover servers. ${leftoverRule("longer ago than harbour.leftoverHours says")} Nor can it without an open folder on this computer, or while a drive does not answer.`
};

/** Why the list is empty. There is no snapshot before the first scan, nor while the scanner does not run. */
export function emptyLabel(snapshot: Snapshot | null, scope: Scope, query: string) {
  if (!snapshot) return "No scan to show.";
  return (!query && EMPTY[scope]) || "No matching sockets";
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
    groups.push({ root: "", name: groups.length ? "Other sockets" : "", sockets: other });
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
