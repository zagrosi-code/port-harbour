import { containerAt, type Published } from "../../../src/docker";
import { folderName } from "../../../src/rows";
import { activityLabel, clientTotal, routeLabel, type Conn, type DockerContainer, type Snapshot } from "../types";

export const SCOPES = ["All", "Forwards", "Connected", "Idle"] as const;
export type Scope = (typeof SCOPES)[number];

/** The container behind each socket that has one. */
export function findContainers(conns: Conn[], containers: DockerContainer[]) {
  const published = new Map<Conn, Published>();
  for (const conn of conns) {
    const found = containerAt(conn, conns, containers);
    if (found) published.set(conn, found);
  }
  return published;
}

export function filterSockets(conns: Conn[], published: Map<Conn, Published>, scope: Scope, query: string) {
  return conns.filter((c) => {
    if (scope === "Forwards" && !c.forward) return false;
    if (scope === "Idle" && c.clients !== 0) return false;
    if (scope === "Connected" && !c.clients) return false;
    if (!query) return true;
    const behind = published.get(c);
    const fields = [String(c.port), c.process, c.proto, c.local, c.project, c.framework, c.project_root,
      behind?.container.name, behind?.container.image, routeLabel(c, behind), activityLabel(c)];
    return fields.some((field) => field?.toLowerCase().includes(query));
  });
}

export function groupSockets(conns: Conn[]) {
  const byRoot = new Map<string, Conn[]>();
  const other: Conn[] = [];
  for (const c of conns) {
    if (c.project_root) {
      const group = byRoot.get(c.project_root);
      if (group) group.push(c);
      else byRoot.set(c.project_root, [c]);
    } else {
      other.push(c);
    }
  }
  const countsByName = new Map<string, number>();
  const groups = Array.from(byRoot, ([root, sockets]) => {
    const name = folderName(root);
    countsByName.set(name, (countsByName.get(name) ?? 0) + 1);
    return { root, name, sockets };
  });
  for (const group of groups) {
    if ((countsByName.get(group.name) ?? 0) > 1) group.name = group.root;
  }
  if (other.length) {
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
